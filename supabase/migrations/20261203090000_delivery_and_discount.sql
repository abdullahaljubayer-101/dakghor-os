-- Delivery charge (from Shopify's shipping line, editable before Send) and a manual discount.
-- total_amount stays the final amount: items + delivery_charge - discount.
alter table public.orders
  add column delivery_charge numeric(12,2) not null default 0 check (delivery_charge >= 0),
  add column discount numeric(12,2) not null default 0 check (discount >= 0);
