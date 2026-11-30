-- Preserve the unit recorded at purchase. Historical rows without a unit prompt
-- remain unassigned rather than inheriting today's truck on a reassigned card.
alter table public.fuel_transactions add column billing_unit text;

create function public.transaction_prompt_unit(prompts jsonb) returns text
language sql immutable set search_path = '' as $$
  select nullif(trim(p->>'value'),'') from jsonb_array_elements(prompts) p
  where upper(regexp_replace(p->>'type','[^a-zA-Z]','','g')) in ('UNIT','UNITNUMBER','TRUCK','TRUCKNUMBER')
  and nullif(trim(p->>'value'),'') is not null limit 1
$$;

update public.fuel_transactions set billing_unit = public.transaction_prompt_unit(prompt_values)
where jsonb_array_length(prompt_values) > 0;

update public.fuel_transactions t set billing_unit = nullif(trim(c.unit_number),'')
from public.fuel_cards c where t.billing_unit is null and t.fuel_card_id=c.id
and t.customer_id=c.customer_id and c.updated_at <= t.transaction_date;

-- Card sync also updates unrelated fields. Track actual assignment changes so
-- later syncs can resolve the unit in effect when a purchase happened.
create table public.billing_card_assignments (
  card_id uuid not null references public.fuel_cards(id) on delete cascade,
  -- Unmatched cards and gaps between assignments are part of the history.
  customer_id uuid,
  effective_at timestamptz not null,
  unit text,
  primary key(card_id,effective_at)
);
alter table public.billing_card_assignments enable row level security;
revoke all on public.billing_card_assignments from public,anon,authenticated;
insert into public.billing_card_assignments
select id,customer_id,updated_at,nullif(trim(unit_number),'') from public.fuel_cards;
create function public.record_billing_assignment() returns trigger language plpgsql
security definer set search_path = public,pg_temp as $$
begin
  if tg_op='UPDATE' then
    if (old.unit_number,old.customer_id) is not distinct from (new.unit_number,new.customer_id) then return new; end if;
  end if;
  insert into public.billing_card_assignments values(new.id,new.customer_id,clock_timestamp(),nullif(trim(new.unit_number),''));
  return new;
end $$;
create trigger record_billing_assignment after insert or update of unit_number,customer_id on public.fuel_cards
for each row execute function public.record_billing_assignment();

create function public.capture_billing_unit() returns trigger language plpgsql security definer set search_path = public,pg_temp as $$
begin
  new.billing_unit := public.transaction_prompt_unit(new.prompt_values);
  if tg_op = 'UPDATE' then
    new.billing_unit := coalesce(old.billing_unit,new.billing_unit);
    return new;
  end if;
  if new.billing_unit is null then
    select case when h.customer_id=new.customer_id then h.unit end into new.billing_unit
    from public.billing_card_assignments h where h.card_id=new.fuel_card_id
    and h.effective_at<=new.transaction_date order by h.effective_at desc limit 1;
  end if;
  return new;
end $$;
create trigger capture_billing_unit before insert or update of prompt_values on public.fuel_transactions
for each row execute function public.capture_billing_unit();

create table public.fleet_invoices (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.customers(id),
  issued_at timestamptz not null default now(),
  issued_by uuid not null references auth.users(id),
  due_date date not null,
  snapshot jsonb not null
);
create index fleet_invoices_customer_idx on public.fleet_invoices(customer_id,id desc);
create table public.fleet_invoice_charges (
  transaction_id uuid primary key references public.fuel_transactions(id),
  invoice_id bigint not null references public.fleet_invoices(id)
);
alter table public.fleet_invoices enable row level security;
alter table public.fleet_invoice_charges enable row level security;
revoke all on public.fleet_invoices, public.fleet_invoice_charges from public,anon,authenticated;
grant select on public.fleet_invoices,public.fleet_invoice_charges to authenticated;
create policy invoice_staff_read on public.fleet_invoices for select to authenticated using(public.has_full_crm_access());
create policy invoice_charge_staff_read on public.fleet_invoice_charges for select to authenticated using(public.has_full_crm_access());

create function public.fleet_billing_report(p_customer uuid,p_start date,p_end date,p_unit text default null)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare customer jsonb; charges jsonb; eligible jsonb;
begin
  if not public.has_full_crm_access() then raise exception 'Forbidden'; end if;
  if p_start is null or p_end is null or p_start > p_end then raise exception 'Invalid period'; end if;
  select jsonb_build_object('name',coalesce(company_name,contact_name,'Customer'),'email',email,'phone',phone,
    'reference',coalesce(wex_company_xref,wex_carrier_id,c.id::text),
    'address',(select concat_ws(', ',nullif(a.business_physical_address,''),nullif(a.address_line_2,''),
        nullif(a.city,''),nullif(a.state_province,''),nullif(a.postal_code,''))
      from applications a where a.auth_user_id=c.auth_user_id and a.status='approved'
      and lower(trim(a.company_legal_name))=lower(trim(c.company_name))
      order by a.created_at desc,a.id limit 1)) into strict customer from customers c where c.id=p_customer;
  select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'unit',t.billing_unit,'date',t.transaction_date,
    'driver',coalesce(concat_ws(' ',d.first_name,d.last_name),''),'card',right(c.card_last4,4),
    'merchant',t.merchant_name,'city',t.merchant_city,'state',t.merchant_state,'items',t.line_items,
    'amount',t.amount,'savings',t.savings,'fees',t.fees_total,'gallons',t.gallons,'currency',coalesce(nullif(t.billing_currency,''),'USD'),
    'invoice',b.invoice_id) order by t.transaction_date,t.id),'[]') into charges
  from fuel_transactions t left join drivers d on d.id=t.driver_id and d.customer_id=t.customer_id
  left join fuel_cards c on c.id=t.fuel_card_id and c.customer_id=t.customer_id
  left join fleet_invoice_charges b on b.transaction_id=t.id
  where t.customer_id=p_customer and t.status='posted' and t.type <> 'payment'
    and t.transaction_date >= (p_start::timestamp at time zone 'UTC')
    and t.transaction_date < ((p_end+1)::timestamp at time zone 'UTC')
    and (p_unit is null or coalesce(t.billing_unit,'')=p_unit);
  select coalesce(jsonb_agg(x order by ord),'[]') into eligible
    from jsonb_array_elements(charges) with ordinality as r(x,ord) where x->>'invoice' is null;
  return jsonb_build_object('customer',customer,'start',p_start,'end',p_end,'unit',p_unit,'charges',charges,'revision',md5(eligible::text));
end $$;

create function public.issue_fleet_invoice(p_customer uuid,p_start date,p_end date,p_unit text,p_revision text,p_due date,p_issuer jsonb)
returns bigint language plpgsql security definer set search_path = public,pg_temp as $$
declare report jsonb; charges jsonb; issued bigint;
begin
  if not public.has_full_crm_access() then raise exception 'Forbidden'; end if;
  if p_due is null or p_due < (now() at time zone 'UTC')::date then raise exception 'Invalid due date'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_customer::text,0));
  report := public.fleet_billing_report(p_customer,p_start,p_end,p_unit);
  if report->>'revision' is distinct from p_revision then raise exception 'Charges changed. Refresh the preview.'; end if;
  select jsonb_agg(x order by ord) into charges from jsonb_array_elements(report->'charges') with ordinality r(x,ord)
    where x->>'invoice' is null;
  if charges is null then raise exception 'No unbilled charges'; end if;
  if exists(select from jsonb_array_elements(charges) x where upper(x->>'currency') <> 'USD') then raise exception 'Only USD invoices are supported'; end if;
  insert into fleet_invoices(customer_id,issued_by,due_date,snapshot)
    values(p_customer,auth.uid(),p_due,jsonb_set(report,'{charges}',charges) || jsonb_build_object('issuer',p_issuer)) returning id into issued;
  insert into fleet_invoice_charges select (x->>'id')::uuid,issued from jsonb_array_elements(charges) x;
  return issued;
end $$;
revoke all on function public.fleet_billing_report(uuid,date,date,text),public.issue_fleet_invoice(uuid,date,date,text,text,date,jsonb) from public,anon;
grant execute on function public.fleet_billing_report(uuid,date,date,text),public.issue_fleet_invoice(uuid,date,date,text,text,date,jsonb) to authenticated;

revoke all on function public.capture_billing_unit(),public.record_billing_assignment() from public,anon,authenticated;
