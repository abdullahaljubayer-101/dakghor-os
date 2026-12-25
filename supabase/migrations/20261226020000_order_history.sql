-- Orders from before Shopify (the old website and the sheets) live in the same table, with source 'website' or
-- 'sheet'. They are read only, and what the courier and the old website knew about them is kept here.
alter table public.orders add column history jsonb;

comment on column public.orders.history is
  'Only for old orders: courier, consignment, status, collected, fee, website (the order number there), cancelledParcels';

alter table public.orders add constraint orders_history_source
  check (history is null or source in ('website', 'sheet'));

-- To show every order of one customer.
create index orders_business_phone_idx on public.orders (business_id, phone);
