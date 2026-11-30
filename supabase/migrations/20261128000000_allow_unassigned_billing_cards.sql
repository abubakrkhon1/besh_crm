-- Existing installations of fleet billing also need to accept unmatched WEX cards.
alter table public.billing_card_assignments alter column customer_id drop not null;
