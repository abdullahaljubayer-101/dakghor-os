alter table public.orders add column usual_delivery numeric(12,2) check (usual_delivery >= 0);
comment on column public.orders.usual_delivery is
  'What the delivery costs without free delivery. Kept from the bKash money when the customer refuses the parcel. Null: not known, so it goes by the address.';
update public.orders set usual_delivery = delivery_charge
where source in ('shopify', 'chat', 'phone') and delivery_charge > 0;
