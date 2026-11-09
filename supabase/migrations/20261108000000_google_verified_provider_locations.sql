alter table public.fuel_locations
  add column google_verification_status text not null default 'unverified'
    check (google_verification_status in ('unverified', 'pending', 'verified', 'mismatch', 'error')),
  add column google_place_id text,
  add column google_verified_at timestamptz,
  add column google_verification_error text;

create index fuel_locations_mobile_map_idx
  on public.fuel_locations (google_verification_status, missing_from_latest_import, latitude, longitude)
  where location_status = 'active';

comment on column public.fuel_locations.google_verification_status is
  'Controls mobile-map eligibility. Only verified provider locations are returned to drivers.';

create or replace function public.queue_changed_fuel_location_for_google_verification()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.latitude is distinct from new.latitude
    or old.longitude is distinct from new.longitude
    or old.city is distinct from new.city
    or old.state is distinct from new.state
    or old.provider is distinct from new.provider then
    new.google_verification_status := 'pending';
    new.google_place_id := null;
    new.google_verified_at := null;
    new.google_verification_error := null;
  end if;
  return new;
end;
$$;

drop trigger if exists fuel_locations_queue_google_verification on public.fuel_locations;
create trigger fuel_locations_queue_google_verification
before update of provider, city, state, latitude, longitude
on public.fuel_locations
for each row execute function public.queue_changed_fuel_location_for_google_verification();

revoke all on function public.queue_changed_fuel_location_for_google_verification() from public;
