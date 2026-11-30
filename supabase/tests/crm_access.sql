-- Run with psql -X -v ON_ERROR_STOP=1 -f supabase/tests/crm_access.sql against a migrated local database.
-- The transaction uses synthetic tenants and never commits fixture data.
begin;
do $$
declare
  account_a uuid := gen_random_uuid(); account_b uuid := gen_random_uuid();
  driver_user uuid := gen_random_uuid(); portal_user uuid := gen_random_uuid();
  manager_user uuid := gen_random_uuid(); driver_id uuid := gen_random_uuid();
begin
  insert into public.customers(id,type,contact_name,email,status) values
    (account_a,'company','Access test A',account_a || '@example.invalid','active'),
    (account_b,'company','Access test B',account_b || '@example.invalid','active');
  insert into auth.users(id,email) select u,u || '@example.invalid'
    from unnest(array[driver_user,portal_user,manager_user]) u;
  insert into public.profiles(id,auth_user_id,role,customer_id,is_active) values
    (driver_user,driver_user,'driver',null,true),
    (portal_user,portal_user,'customer_admin',account_a,true),
    (manager_user,manager_user,'general_manager',null,true)
    on conflict (auth_user_id) do update set role=excluded.role,customer_id=excluded.customer_id,is_active=true;
  insert into public.drivers(id,customer_id,auth_user_id,first_name,last_name,status,onboarding_status)
    values(driver_id,account_a,driver_user,'Access','Test','active','active');
  insert into public.fuel_cards(customer_id,driver_id,card_last4,provider,status) values
    (account_a,driver_id,'1111','wex_efs','active'),(account_b,null,'2222','wex_efs','active');
  insert into public.drivers(customer_id,first_name,last_name) values(account_b,'Second','Driver');
  insert into public.driver_invitations(driver_id,recipient_email,token_hash,expires_at,created_by)
    select d.id,d.id || '@example.invalid',repeat(replace(d.id::text,'-',''),2),now()+interval '1 day',manager_user
    from public.drivers d where d.customer_id in (account_a,account_b);
  insert into public.fuel_card_operations(customer_id,fuel_card_id,operation_type,idempotency_key)
    select c.customer_id,c.id,'freeze',gen_random_uuid() from public.fuel_cards c where c.customer_id in (account_a,account_b);
  insert into public.fuel_card_restrictions(fuel_card_id)
    select c.id from public.fuel_cards c where c.customer_id in (account_a,account_b);
  insert into public.fuel_transactions(customer_id,fuel_card_id,type,amount)
    select c.customer_id,c.id,'fuel_purchase',10 from public.fuel_cards c where c.customer_id in (account_a,account_b);
  perform set_config('test.account_a',account_a::text,true),set_config('test.account_b',account_b::text,true),
    set_config('test.driver',driver_user::text,true),set_config('test.portal',portal_user::text,true),
    set_config('test.manager',manager_user::text,true);
end $$;

set local role authenticated;
do $$
declare
  a uuid := current_setting('test.account_a')::uuid;
  b uuid := current_setting('test.account_b')::uuid;
  portal_view text;
  visible_rows integer;
  own_rows integer;
begin
  if exists (select from pg_class where relnamespace='public'::regnamespace and relkind in ('p','r')
    and (not relrowsecurity or has_table_privilege(current_user,oid,'truncate,trigger,maintain,references'))) then
    raise exception 'Unsafe browser table privileges or missing RLS'; end if;
  if has_column_privilege(current_user,'public.applications','social_security_number','SELECT')
    or has_column_privilege(current_user,'public.fuel_cards','card_fingerprint','SELECT')
    or has_table_privilege(current_user,'public.customer_portal_customer','UPDATE')
    or has_table_privilege(current_user,'public.application_portal_sessions','SELECT')
    then raise exception 'Private fields or privileged operations exposed'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('test.driver'),true);
  if not exists(select id from public.fuel_cards where customer_id=a)
    or exists(select id from public.fuel_cards where customer_id=b)
    or public.is_customer_active(b) then raise exception 'Driver isolation failed'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('test.portal'),true);
  foreach portal_view in array array['customer','drivers','driver_invitations','fuel_cards',
    'fuel_transactions','card_operations','card_restrictions'] loop
    execute format('select count(*), count(*) filter (where %I = $1) from public.%I',
      case when portal_view='customer' then 'id' else 'customer_id' end,
      'customer_portal_' || portal_view) into visible_rows, own_rows using a;
    if visible_rows <> 1 or own_rows <> 1 then raise exception 'Tenant projection failed: %', portal_view; end if;
    if has_table_privilege('anon','public.customer_portal_' || portal_view,'SELECT')
      or has_table_privilege(current_user,'public.customer_portal_' || portal_view,'INSERT,UPDATE,DELETE')
      then raise exception 'Unexpected view privilege: %',portal_view; end if;
  end loop;
  if (select count(*) from public.customer_portal_customer) <> 1
    or not exists(select id from public.customer_portal_fuel_cards where customer_id=a)
    or exists(select id from public.customer_portal_fuel_cards where customer_id=b)
    or exists(select id from public.customers where id=a)
    then raise exception 'Portal isolation failed'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('test.manager'),true);
  if not public.is_admin(auth.uid()) or (select count(id) from public.fuel_cards where customer_id in (a,b)) <> 2
    then raise exception 'Manager access failed'; end if;
  perform public.get_fuel_card_inventory_summary();
end $$;
reset role;
update public.profiles set is_active=false where auth_user_id=current_setting('test.driver')::uuid;
update public.customers set status='suspended' where id=current_setting('test.account_a')::uuid;
set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claim.sub',current_setting('test.driver'),true);
  if exists(select id from public.fuel_cards) then raise exception 'Disabled driver retained access'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('test.portal'),true);
  if exists(select id from public.customer_portal_customer) then raise exception 'Suspended tenant retained access'; end if;
end $$;
set local role anon;
do $$
begin
  if exists(select from pg_proc where pronamespace='public'::regnamespace and has_function_privilege(current_user,oid,'EXECUTE'))
    then raise exception 'Anonymous role can execute CRM functions'; end if;
end $$;
rollback;
