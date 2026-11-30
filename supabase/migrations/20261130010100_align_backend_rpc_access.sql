-- Status reads remain constrained by the active-staff WEX policies.
grant select on public.wex_sync_alerts, public.wex_sync_jobs, public.wex_sync_state to authenticated;

-- Preserve the deployed backend read/report surface and helper calls used by
-- tenant views and triggers. Write RPCs with a human actor use their JWT.
grant execute on function
  public.available_sales_agents_for_current_manager(),
  public.can_insert_lead(uuid, uuid, uuid),
  public.can_update_lead(uuid, uuid, uuid),
  public.can_view_lead(uuid, uuid, uuid),
  public.current_customer_id(),
  public.current_profile_id(),
  public.current_user_role(),
  public.export_fuel_transaction_search_page(text, text, timestamptz, timestamptz, text, uuid, uuid, text, timestamptz, uuid, integer),
  public.fleet_billing_report(uuid, date, date, text),
  public.general_manager_dashboard(timestamptz, timestamptz),
  public.general_manager_transaction_dashboard(timestamptz, timestamptz),
  public.get_customer_daily_spend(uuid, timestamptz),
  public.get_customer_inventory_summary(),
  public.get_fuel_card_inventory_summary(),
  public.get_transaction_period_summary(text, timestamptz, timestamptz, timestamptz),
  public.has_any_role(text[]),
  public.has_full_crm_access(),
  public.is_admin(uuid),
  public.is_customer_active(uuid),
  public.is_direct_report(uuid),
  public.lead_workspace_summary(uuid, timestamptz, timestamptz, text, text, text, text, text, timestamptz, timestamptz),
  public.sales_agent_dashboard(),
  public.sales_manager_agent_performance(timestamptz, timestamptz),
  public.sales_manager_dashboard(timestamptz, timestamptz),
  public.search_fuel_transaction_page(text, text, timestamptz, timestamptz, text, uuid, uuid, text, integer, integer)
to service_role;

revoke execute on function
  public.assign_sales_agent_to_current_manager(uuid),
  public.import_provider_station_prices(text, uuid, text, text, jsonb, jsonb),
  public.issue_fleet_invoice(uuid, date, date, text, text, date, jsonb),
  public.set_fuel_location_customer_price(uuid, numeric, boolean),
  public.set_station_margin_price(text, numeric, numeric, numeric, date, text),
  public.set_station_savings_price(text, numeric, date, text)
from service_role;
