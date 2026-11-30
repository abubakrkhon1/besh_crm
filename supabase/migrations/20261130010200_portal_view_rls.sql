-- The API exposes only portal projections. Their owner must pass RLS on the
-- source rows without granting browser roles direct access to raw CRM records.
create role crm_portal_view_reader nologin noinherit;
grant crm_portal_view_reader to postgres;
grant usage, create on schema public to crm_portal_view_reader;
grant execute on function public.current_customer_id() to crm_portal_view_reader;

grant select (id, company_name, contact_name, email, phone, status, current_balance, credit_limit, monthly_spend, last_synced_at)
  on public.customers to crm_portal_view_reader;
grant select (id, customer_id, first_name, last_name, display_name, email, phone, status, onboarding_status, auth_user_id, external_driver_id, provider_status, last_synced_at)
  on public.drivers to crm_portal_view_reader;
grant select (id, customer_id, driver_id, card_last4, status, driver_name, external_driver_id, unit_number, policy_number, daily_limit, weekly_limit, monthly_limit, gallon_limit, daily_transaction_limit, weekly_transaction_limit, monthly_transaction_limit, last_synced_at, provider)
  on public.fuel_cards to crm_portal_view_reader;
grant select (id, customer_id, fuel_card_id, driver_id, transaction_date, status, merchant_name, merchant_address, merchant_city, merchant_state, merchant_zip, gallons, amount, savings, provider_transaction_type)
  on public.fuel_transactions to crm_portal_view_reader;
grant select (id, driver_id, recipient_email, status, expires_at, sent_at, claimed_at, revoked_at, created_at)
  on public.driver_invitations to crm_portal_view_reader;
grant select (id, fuel_card_id, fuel_only, allow_def, allow_maintenance, allowed_states, blocked_states, allowed_merchants, blocked_merchants, start_time, end_time)
  on public.fuel_card_restrictions to crm_portal_view_reader;
grant select (id, fuel_card_id, customer_id, operation_type, status, requested_at, completed_at)
  on public.fuel_card_operations to crm_portal_view_reader;

create policy portal_projection_read on public.customers
  for select to crm_portal_view_reader using (id = (select public.current_customer_id()));
create policy portal_projection_read on public.drivers
  for select to crm_portal_view_reader using (customer_id = (select public.current_customer_id()));
create policy portal_projection_read on public.fuel_cards
  for select to crm_portal_view_reader using (customer_id = (select public.current_customer_id()));
create policy portal_projection_read on public.fuel_transactions
  for select to crm_portal_view_reader using (customer_id = (select public.current_customer_id()));
create policy portal_projection_read on public.driver_invitations
  for select to crm_portal_view_reader using (exists (select 1 from public.drivers d where d.id = driver_invitations.driver_id and d.customer_id = (select public.current_customer_id())));
create policy portal_projection_read on public.fuel_card_restrictions
  for select to crm_portal_view_reader using (exists (select 1 from public.fuel_cards c where c.id = fuel_card_restrictions.fuel_card_id and c.customer_id = (select public.current_customer_id())));
create policy portal_projection_read on public.fuel_card_operations
  for select to crm_portal_view_reader using (customer_id = (select public.current_customer_id()));

create or replace view public.customer_portal_fuel_transactions
with (security_barrier = true)
as
select
  transaction.id,
  transaction.customer_id,
  card.id as fuel_card_id,
  transaction.driver_id,
  transaction.transaction_date,
  transaction.status,
  transaction.merchant_name,
  transaction.merchant_address,
  transaction.merchant_city,
  transaction.merchant_state,
  transaction.merchant_zip,
  transaction.gallons,
  transaction.amount,
  transaction.savings,
  transaction.provider_transaction_type,
  card.card_last4
from public.fuel_transactions as transaction
left join public.fuel_cards as card on card.id = transaction.fuel_card_id
  and card.customer_id = transaction.customer_id
where transaction.customer_id = public.current_customer_id();

alter view public.customer_portal_customer owner to crm_portal_view_reader;
alter view public.customer_portal_drivers owner to crm_portal_view_reader;
alter view public.customer_portal_fuel_cards owner to crm_portal_view_reader;
alter view public.customer_portal_fuel_transactions owner to crm_portal_view_reader;
alter view public.customer_portal_driver_invitations owner to crm_portal_view_reader;
alter view public.customer_portal_card_restrictions owner to crm_portal_view_reader;
alter view public.customer_portal_card_operations owner to crm_portal_view_reader;
revoke create on schema public from crm_portal_view_reader;
