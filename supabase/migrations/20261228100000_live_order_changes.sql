alter table public.orders add column changing_until timestamptz;
comment on column public.orders.changing_until is
  'Set while DakghorOS itself changes this order in Shopify, so Shopify''s message about it is not taken for a change made there.';
comment on column public.orders.refund_due is
  'bKash money of a cancelled or cheaper order that still has to be sent back by hand. 0 once it was sent.';
