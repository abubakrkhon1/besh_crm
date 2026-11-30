-- Apply least privilege to the CRM's Data API surface. Service workers use their
-- own credentials; ordinary users share authenticated and are scoped by RLS.
revoke truncate, references, trigger, maintain on all tables in schema public
  from public, anon, authenticated, service_role;
revoke all on all tables in schema public from public, anon;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke create on schema public from public, anon, authenticated;

-- Browser grants on new objects are opt-in. Global PUBLIC EXECUTE is a
-- PostgreSQL default and cannot be removed with a per-schema REVOKE.
alter default privileges for role postgres in schema public revoke all on tables from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from public, anon, authenticated, service_role;
alter default privileges for role postgres revoke execute on functions from public;

-- Invitations, uploads, sessions, and worker leases have no browser consumers.
revoke all on public.application_invitations, public.application_access_links,
  public.application_document_requests, public.application_document_upload_intents,
  public.application_documents, public.application_portal_sessions, public.wex_worker_leases
  from authenticated;
grant select, insert, update, delete on public.application_invitations, public.application_access_links,
  public.application_document_requests, public.application_document_upload_intents,
  public.application_documents, public.application_portal_sessions, public.wex_worker_leases,
  public.wex_sync_state, public.wex_sync_alerts, public.wex_sync_jobs, public.fuel_locations,
  public.fuel_location_prices, public.provider_price_imports, public.provider_price_import_rows,
  public.provider_price_file_mappings, public.lead_activities to service_role;

-- Billing writes occur through checked definer routines and their triggers.
revoke insert, update, delete on public.fleet_invoices, public.fleet_invoice_charges,
  public.billing_card_assignments from service_role;
grant select on public.fleet_invoices, public.fleet_invoice_charges, public.billing_card_assignments to service_role;
revoke all on public.fleet_invoices_id_seq from service_role;
grant usage, select on public.provider_price_import_rows_id_seq to service_role;
revoke update on public.provider_price_import_rows_id_seq from service_role;

-- Existing security-barrier views use current_customer_id() and intentionally
-- expose safe columns without granting portal tenants access to the base rows.
revoke all on public.customer_portal_customer, public.customer_portal_drivers,
  public.customer_portal_fuel_cards, public.customer_portal_fuel_transactions,
  public.customer_portal_driver_invitations, public.customer_portal_card_operations,
  public.customer_portal_card_restrictions from authenticated, service_role;
grant select on public.customer_portal_customer, public.customer_portal_drivers,
  public.customer_portal_fuel_cards, public.customer_portal_fuel_transactions,
  public.customer_portal_driver_invitations, public.customer_portal_card_operations,
  public.customer_portal_card_restrictions to authenticated, service_role;

revoke delete on public.provider_price_file_mappings, public.fuel_locations, public.applications from authenticated;
revoke insert, update, delete on public.provider_price_import_rows, public.provider_price_imports,
  public.fuel_location_prices from authenticated;

revoke select on public.fuel_cards from authenticated;
grant select (id, customer_id, driver_id, card_last4, provider, status, daily_limit,
  weekly_limit, monthly_limit, gallon_limit, issued_at, activated_at, created_at,
  updated_at, policy_number, unit_number, external_driver_id, driver_name, company_xref,
  payroll_status, payroll_use, is_overridden, override_code, gps_id, vin, zone_id,
  info_source, policy_subfleet, card_subfleet, last_synced_at, refreshing_limit_source,
  daily_transaction_limit, weekly_transaction_limit, monthly_transaction_limit)
  on public.fuel_cards to authenticated;

-- Consolidate old permissive application policies. The server's application
-- submission path accepts only an active driver submitting their own form.
drop policy "Admins can update all applications" on public.applications;
drop policy "Admins can view all applications" on public.applications;
drop policy "Applicants can insert own applications" on public.applications;
drop policy "Applicants can view own applications" on public.applications;
drop policy applications_admin_select_all on public.applications;
drop policy applications_admin_update on public.applications;
drop policy applications_insert_own on public.applications;
drop policy applications_select_own on public.applications;
drop policy applications_sales_manager_select on public.applications;
drop policy applications_sales_manager_update on public.applications;
create policy applications_read on public.applications for select to authenticated
using (public.has_any_role(array['owner','admin','general_manager','sales_manager'])
  or (auth_user_id = (select auth.uid()) and public.current_user_role() = 'driver'));
create policy applications_submit on public.applications for insert to authenticated
with check (auth_user_id = (select auth.uid()) and public.current_user_role() = 'driver'
  and status = 'pending' and terms_accepted and authorized_signer);
create policy applications_review on public.applications for update to authenticated
using (public.has_any_role(array['owner','admin','general_manager','sales_manager']))
with check (public.has_any_role(array['owner','admin','general_manager','sales_manager']));

-- Policies pass the caller's identity. Do not expose a general identity lookup.
create or replace function public.is_admin(user_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(user_id = auth.uid() and public.has_full_crm_access(), false);
$$;

create or replace function public.is_customer_active(p_customer_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select exists (
    select 1 from public.customers c join public.drivers d on d.customer_id = c.id
    where c.id = p_customer_id and c.status = 'active' and d.auth_user_id = auth.uid()
      and d.status = 'active' and d.onboarding_status = 'active'
      and public.current_user_role() = 'driver'
  );
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_admin(uuid) to authenticated;
revoke execute on function public.transaction_prompt_unit(jsonb) from authenticated;
grant execute on function public.transaction_prompt_unit(jsonb) to service_role;
do $$
declare routine regprocedure;
begin
  for routine in select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from authenticated, service_role', routine);
  end loop;
end;
$$;
