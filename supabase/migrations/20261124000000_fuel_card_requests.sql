create table public.fuel_card_requests (
  id uuid primary key default gen_random_uuid(),
  operation text not null check (operation in ('issue', 'replace_lost', 'replace_stolen', 'reissue_damaged', 'remove')),
  status text not null default 'requested' check (status in ('requested', 'in_progress', 'completed', 'cancelled')),
  customer_id uuid references public.customers(id),
  fuel_card_id uuid references public.fuel_cards(id),
  card_last4 text,
  details text not null check (char_length(details) between 1 and 500),
  provider_reference text check (char_length(provider_reference) <= 100),
  requested_by uuid not null references auth.users(id),
  requested_at timestamptz not null default now(),
  claimed_by uuid references auth.users(id),
  claimed_at timestamptz,
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  check ((operation = 'issue' and fuel_card_id is null and customer_id is not null)
    or (operation <> 'issue' and fuel_card_id is not null))
);

create unique index fuel_card_requests_one_open_per_card
  on public.fuel_card_requests (fuel_card_id)
  where fuel_card_id is not null and status in ('requested', 'in_progress');

create unique index fuel_card_requests_one_matching_open_issue
  on public.fuel_card_requests (customer_id, lower(details))
  where operation = 'issue' and status in ('requested', 'in_progress');

create index fuel_card_requests_queue on public.fuel_card_requests (status, requested_at desc);

alter table public.fuel_card_requests enable row level security;
revoke all on public.fuel_card_requests from public, anon, authenticated;
grant select on public.fuel_card_requests to authenticated;
grant all on public.fuel_card_requests to service_role;

create policy fuel_card_requests_read on public.fuel_card_requests for select to authenticated
using (exists (
  select 1 from public.profiles
  where auth_user_id = auth.uid() and is_active and role in ('owner', 'general_manager')
));
