-- Steadfast payouts (withdrawals) and the parcels each one paid for.
create table public.steadfast_payouts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  payment_id text not null,                 -- e.g. SFC-33678881
  status_label text not null,               -- Steadfast's status, "paid" once the money is sent
  collected numeric(12,2) not null default 0,       -- cash collected from customers
  delivery_charges numeric(12,2) not null default 0, -- Steadfast's delivery bill
  cod_charge numeric(12,2) not null default 0,       -- Steadfast's COD charge
  received numeric(12,2) not null default 0,         -- what reached your account
  method text,
  parcels integer not null default 0,
  steadfast_created_at timestamptz,
  paid_at timestamptz,
  synced_at timestamptz not null default now(),
  unique (business_id, payment_id)
);
create index steadfast_payouts_business_created_idx on public.steadfast_payouts (business_id, steadfast_created_at desc);

create table public.steadfast_payout_items (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null references public.steadfast_payouts (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  consignment_id bigint not null,
  invoice text not null,
  cod_amount numeric(12,2) not null default 0, -- collected (delivered / partial); booked COD for returned parcels
  delivery_status text not null,
  unique (payout_id, consignment_id)
);
create index steadfast_payout_items_order_idx on public.steadfast_payout_items (order_id);
create index steadfast_payout_items_business_idx on public.steadfast_payout_items (business_id);

alter table public.steadfast_payouts enable row level security;
alter table public.steadfast_payout_items enable row level security;
grant select, insert, update on public.steadfast_payouts to authenticated;
grant select, insert, update on public.steadfast_payout_items to authenticated;

create policy "Owners manage their payouts" on public.steadfast_payouts
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Owners manage their payout items" on public.steadfast_payout_items
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
