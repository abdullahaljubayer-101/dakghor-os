-- Phase 4: products, stock history, purchases and returned parcels.

-- 1. Products, one row per Shopify variant. Shopify's "available" number is the truth; `stock` mirrors it.
create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  shopify_product_id bigint not null,
  shopify_variant_id bigint not null,
  inventory_item_id bigint not null,
  title text not null,
  variant_title text,
  product_type text not null default '',
  status text not null check (status in ('active', 'draft', 'archived', 'unlisted', 'deleted')),
  price numeric(12,2) not null default 0,
  compare_at_price numeric(12,2),
  cost numeric(12,2),
  stock integer not null default 0,          -- free to sell
  committed integer not null default 0,      -- promised to orders that aren't delivered yet
  low_stock_at integer not null default 2 check (low_stock_at >= 0),
  image_url text,
  handle text,
  tags text[] not null default '{}',
  description text not null default '',
  shopify_created_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, shopify_variant_id)
);
create index products_shopify_product_idx on public.products (business_id, shopify_product_id);
create index products_inventory_item_idx on public.products (business_id, inventory_item_id);
create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

-- 2. Purchases. Paying for them happens in the cash book, linked by purchase_id.
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  supplier text not null check (length(trim(supplier)) between 1 and 80),
  purchased_on date not null,
  extra_cost numeric(12,2) not null default 0 check (extra_cost >= 0),  -- shipping, commission: shared over the products
  note text check (length(note) <= 500),
  created_at timestamptz not null default now()
);
create index purchases_business_idx on public.purchases (business_id, purchased_on desc);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  purchase_id uuid not null references public.purchases (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity integer not null check (quantity > 0),
  received integer not null default 0 check (received between 0 and quantity),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  unique (purchase_id, product_id)
);
create index purchase_items_product_idx on public.purchase_items (product_id);
create index purchase_items_business_idx on public.purchase_items (business_id);
alter table public.finance_entries add column purchase_id uuid references public.purchases (id) on delete restrict,
  add constraint finance_entries_purchase_check check (purchase_id is null or kind = 'stock');
create index finance_entries_purchase_idx on public.finance_entries (purchase_id) where purchase_id is not null;

-- 3. Every change in stock, and why.
create table public.stock_moves (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  change integer not null check (change <> 0),
  kind text not null check (kind in ('purchase', 'sale', 'cancel', 'return', 'damaged', 'lost', 'count', 'shopify')),
  unit_cost numeric(12,2),
  old_cost numeric(12,2),
  batch uuid,                                -- changes made together, so they can be undone together
  order_id uuid references public.orders (id) on delete set null,
  purchase_id uuid references public.purchases (id) on delete set null,
  note text check (length(note) <= 500),
  created_at timestamptz not null default now()
);
create index stock_moves_product_idx on public.stock_moves (product_id, created_at desc);
create index stock_moves_business_idx on public.stock_moves (business_id, created_at desc);
create index stock_moves_batch_idx on public.stock_moves (batch) where batch is not null;
create index stock_moves_order_idx on public.stock_moves (order_id) where order_id is not null;
create index stock_moves_purchase_idx on public.stock_moves (purchase_id) where purchase_id is not null;

-- 4. Orders: which product each item is, and parcels on their way back.
alter table public.orders
  add column items_linked boolean not null default false,
  add column return_state text check (return_state in ('waiting', 'done')),
  add column returned_at timestamptz,
  add column kept_cost numeric(12,2) not null default 0;  -- partly delivered: cost of what the customer kept
create index orders_unlinked_idx on public.orders (business_id) where not items_linked;
create index orders_return_idx on public.orders (business_id) where return_state = 'waiting';

-- 5. Stock changes DakghorOS makes itself. Saved here first, then in Shopify, and undone if Shopify refuses, so
--    Shopify's own message about the change finds nothing left to record.
create function public.record_stock(business uuid, batch_id uuid, moves jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.products where business_id = business
    and id in (select (m ->> 'product_id')::uuid from jsonb_array_elements(moves) m) order by id for update;
  insert into public.stock_moves (business_id, product_id, change, kind, unit_cost, batch, order_id, note)
  select business, p.id, (m ->> 'change')::int, m ->> 'kind', p.cost, batch_id, (m ->> 'order_id')::uuid, m ->> 'note'
  from jsonb_array_elements(moves) m
  join public.products p on p.id = (m ->> 'product_id')::uuid and p.business_id = business;
  update public.products p set stock = p.stock + d.change
  from (select product_id, sum(change)::int as change from public.stock_moves where batch = batch_id group by 1) d
  where p.id = d.product_id;
end;
$$;

-- Products that arrived. The cost becomes the average of what you had and what came in.
create function public.receive_purchase(purchase uuid, batch_id uuid, lines jsonb)
returns void language plpgsql set search_path = '' as $$
declare r record; subtotal numeric; pieces int; extra numeric; landed numeric; held int; average numeric;
begin
  select p.extra_cost, sum(i.quantity * i.unit_cost), sum(i.quantity) into extra, subtotal, pieces
  from public.purchases p join public.purchase_items i on i.purchase_id = p.id where p.id = purchase group by p.id;
  for r in
    select i.id as item_id, i.quantity, i.received, i.unit_cost, i.business_id, (l ->> 'quantity')::int as arrived,
      p.id as product_id, p.stock, p.committed, p.cost
    from jsonb_array_elements(lines) l
    join public.purchase_items i on i.id = (l ->> 'item_id')::uuid and i.purchase_id = purchase
    join public.products p on p.id = i.product_id
    where (l ->> 'quantity')::int > 0
    order by p.id for update of i, p
  loop
    if r.received + r.arrived > r.quantity then raise exception 'More arrived than was bought.' using errcode = 'P0001'; end if;
    landed := r.unit_cost + case when subtotal > 0 then extra * r.unit_cost / subtotal else extra / pieces end;
    held := greatest(r.stock + r.committed, 0);
    average := round(case when r.cost is null then landed else (held * r.cost + r.arrived * landed) / (held + r.arrived) end, 2);
    insert into public.stock_moves (business_id, product_id, change, kind, unit_cost, old_cost, batch, purchase_id)
    values (r.business_id, r.product_id, r.arrived, 'purchase', round(landed, 2), r.cost, batch_id, purchase);
    update public.products set stock = stock + r.arrived, cost = average where id = r.product_id;
    update public.purchase_items set received = received + r.arrived where id = r.item_id;
  end loop;
end;
$$;

create function public.undo_stock(batch_id uuid)
returns void language plpgsql set search_path = '' as $$
declare r record;
begin
  for r in select * from public.stock_moves where batch = batch_id order by product_id for update loop
    update public.products set stock = stock - r.change,
      cost = case when r.kind = 'purchase' then r.old_cost else cost end where id = r.product_id;
    if r.kind = 'purchase' then
      update public.purchase_items set received = received - r.change
      where purchase_id = r.purchase_id and product_id = r.product_id;
    end if;
  end loop;
  delete from public.stock_moves where batch = batch_id;
end;
$$;

-- Makes the stock here match Shopify's. A difference nobody recorded is written down as a change made in Shopify.
-- Messages can arrive in any order, so a late one corrects the last such line instead of adding another.
create function public.settle_stock(business uuid, levels jsonb, move_kind text default 'shopify', for_order uuid default null)
returns integer language plpgsql set search_path = '' as $$
declare r record; diff int; last record; changed int := 0;
begin
  for r in
    select p.id, p.stock, p.cost, (l ->> 'available')::int as available, (l ->> 'committed')::int as committed
    from jsonb_array_elements(levels) l
    join public.products p on p.business_id = business and p.inventory_item_id = (l ->> 'inventory_item_id')::bigint
    where p.stock <> (l ->> 'available')::int or p.committed <> (l ->> 'committed')::int
    order by p.id for update of p
  loop
    diff := r.available - r.stock;
    if diff <> 0 then
      changed := changed + 1;
      select id, change into last from public.stock_moves
      where product_id = r.id and kind = 'shopify' and created_at > now() - interval '2 hours'
      order by created_at desc limit 1;
      if move_kind = 'shopify' and found then
        if last.change + diff = 0 then delete from public.stock_moves where id = last.id;
        else update public.stock_moves set change = change + diff where id = last.id; end if;
      else
        insert into public.stock_moves (business_id, product_id, change, kind, unit_cost, order_id)
        values (business, r.id, diff, move_kind, r.cost, for_order);
      end if;
    end if;
    update public.products set stock = r.available, committed = r.committed where id = r.id;
  end loop;
  return changed;
end;
$$;

-- Saves products as they are in Shopify. `everything`: the list is complete, so what's missing was deleted there.
create function public.sync_products(business uuid, rows jsonb, everything boolean default false)
returns integer language plpgsql set search_path = '' as $$
begin
  insert into public.products as p (business_id, shopify_product_id, shopify_variant_id, inventory_item_id, title,
    variant_title, product_type, status, price, compare_at_price, cost, stock, committed, image_url, handle, tags,
    description, shopify_created_at)
  select business, r.shopify_product_id, r.shopify_variant_id, r.inventory_item_id, r.title, r.variant_title,
    r.product_type, r.status, r.price, r.compare_at_price, r.cost, r.available, r.committed, r.image_url, r.handle,
    r.tags, r.description, r.shopify_created_at
  from jsonb_to_recordset(rows) as r(shopify_product_id bigint, shopify_variant_id bigint, inventory_item_id bigint,
    title text, variant_title text, product_type text, status text, price numeric, compare_at_price numeric,
    cost numeric, available int, committed int, image_url text, handle text, tags text[], description text,
    shopify_created_at timestamptz)
  on conflict (business_id, shopify_variant_id) do update set
    inventory_item_id = excluded.inventory_item_id, title = excluded.title, variant_title = excluded.variant_title,
    product_type = excluded.product_type, status = excluded.status, price = excluded.price,
    compare_at_price = excluded.compare_at_price, cost = excluded.cost, image_url = excluded.image_url,
    handle = excluded.handle, tags = excluded.tags, description = excluded.description
  where (p.inventory_item_id, p.title, p.variant_title, p.product_type, p.status, p.price, p.compare_at_price, p.cost,
      p.image_url, p.handle, p.tags, p.description)
    is distinct from (excluded.inventory_item_id, excluded.title, excluded.variant_title, excluded.product_type,
      excluded.status, excluded.price, excluded.compare_at_price, excluded.cost, excluded.image_url, excluded.handle,
      excluded.tags, excluded.description);
  if everything then
    update public.products set status = 'deleted' where business_id = business and status <> 'deleted'
      and shopify_variant_id not in (select (r ->> 'shopify_variant_id')::bigint from jsonb_array_elements(rows) r);
  end if;
  return public.settle_stock(business, rows);
end;
$$;

-- 6. What the pages show.
create view public.product_list with (security_invoker = true) as
select p.id, p.business_id, p.shopify_product_id, p.shopify_variant_id, p.title, p.variant_title, p.product_type,
  p.status, p.price, p.compare_at_price, p.cost, p.stock, p.committed, p.low_stock_at, p.image_url, p.shopify_created_at,
  case when p.stock <= 0 then 'out' when p.stock <= p.low_stock_at then 'low' else 'ok' end as stock_state,
  coalesce(s.sold_30, 0)::int as sold_30, coalesce(s.sold, 0)::int as sold,
  greatest(p.stock, 0) * coalesce(p.cost, 0) as stock_value
from public.products p
left join (
  select o.business_id, (i ->> 'variantId')::bigint as variant_id, sum((i ->> 'quantity')::int) as sold,
    sum((i ->> 'quantity')::int) filter (where o.shopify_created_at > now() - interval '30 days') as sold_30
  from public.orders o cross join lateral jsonb_array_elements(o.items) i
  where o.items_linked and o.order_status <> 'cancelled' and i ->> 'variantId' is not null
  group by 1, 2
) s on s.business_id = p.business_id and s.variant_id = p.shopify_variant_id;

create view public.product_totals with (security_invoker = true) as
select business_id, count(*) filter (where status = 'active') as products,
  coalesce(sum(greatest(stock, 0)) filter (where status <> 'deleted'), 0) as pieces,
  coalesce(sum(greatest(stock, 0) * cost) filter (where status <> 'deleted'), 0) as cost_value,
  coalesce(sum(greatest(stock, 0) * price) filter (where status <> 'deleted'), 0) as sale_value,
  count(*) filter (where status = 'active' and stock <= 0) as sold_out,
  count(*) filter (where status = 'active' and stock > 0 and stock <= low_stock_at) as low,
  count(*) filter (where status = 'active' and cost is null) as no_cost
from public.products group by 1;

create view public.purchase_list with (security_invoker = true) as
select p.id, p.business_id, p.supplier, p.purchased_on, p.extra_cost, p.note, p.created_at,
  i.pieces, i.received, i.subtotal + p.extra_cost as total, coalesce(f.paid, 0) as paid
from public.purchases p
join lateral (
  select coalesce(sum(quantity), 0)::int as pieces, coalesce(sum(received), 0)::int as received,
    coalesce(sum(quantity * unit_cost), 0) as subtotal
  from public.purchase_items where purchase_id = p.id
) i on true
left join lateral (select sum(amount) as paid from public.finance_entries where purchase_id = p.id) f on true;

create view public.stock_loss_months with (security_invoker = true) as
select business_id, date_trunc('month', created_at at time zone 'Asia/Dhaka')::date as month,
  sum(-change * coalesce(unit_cost, 0)) as amount
from public.stock_moves where kind in ('damaged', 'lost') group by 1, 2;

-- 7. Orders of Tk 0 are products sent to people who make videos: a marketing cost, not a sale.
drop view public.finance_order_months;
drop view public.order_money;
create view public.order_money with (security_invoker = true) as
select m.*, m.collected - m.delivery_fee - m.cod_fee as received,
  m.collected - m.delivery_fee - m.cod_fee - coalesce(m.cost, 0) as profit
from (
  select o.id as order_id, o.business_id, o.order_number, o.order_status = 'complete' as delivered,
    o.order_status = 'complete' and o.total_amount = 0 as pr,
    i.order_id is not null as in_payout,
    ((case when o.order_status = 'complete' then o.delivered_at else i.first_payout end) at time zone 'Asia/Dhaka')::date as money_date,
    case when o.order_status = 'complete' then coalesce(nullif(i.cash, 0), o.total_amount) else coalesce(i.cash, 0) end as collected,
    coalesce(i.delivery_charge, private.usual_delivery_charge(o.shipping_title, o.city, o.address)) as delivery_fee,
    coalesce(i.cod_charge, case when o.payment_status = 'paid_bkash' then 0 else round(o.total_amount * 0.01, 2) end) as cod_fee,
    case when o.order_status = 'complete' then o.product_cost else o.kept_cost end as cost
  from public.orders o
  left join (
    select i.order_id, sum(i.delivery_charge) as delivery_charge, sum(i.cod_charge) as cod_charge,
      min(p.steadfast_created_at) as first_payout,
      sum(case when i.delivery_status in ('delivered', 'partial_delivered') then i.cod_amount else 0 end) as cash
    from public.steadfast_payout_items i join public.steadfast_payouts p on p.id = i.payout_id
    where i.order_id is not null
    group by i.order_id
  ) i on i.order_id = o.id
  where o.source in ('shopify', 'chat', 'phone')
    and (o.order_status = 'complete' or (o.order_status = 'cancelled' and i.order_id is not null))
) m;
create view public.finance_order_months with (security_invoker = true) as
select business_id, date_trunc('month', money_date)::date as month,
  count(*) filter (where delivered and not pr) as delivered, count(*) filter (where not delivered) as returned,
  sum(collected) as collected, sum(delivery_fee) as delivery_fee, sum(cod_fee) as cod_fee,
  coalesce(sum(cost) filter (where not pr), 0) as cost, count(*) filter (where delivered and cost is null) as missing_cost,
  count(*) filter (where pr) as pr_orders, coalesce(sum(cost) filter (where pr), 0) as pr_cost
from public.order_money group by 1, 2;

-- 8. Access.
alter table public.products enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.stock_moves enable row level security;
revoke all on public.products, public.purchases, public.purchase_items, public.stock_moves, public.product_list,
  public.product_totals, public.purchase_list, public.stock_loss_months, public.order_money, public.finance_order_months
  from anon, authenticated;
grant select, insert, update, delete on public.products, public.purchases, public.purchase_items, public.stock_moves to authenticated;
grant select, insert, update on public.products to anon;
grant select, insert, update, delete on public.stock_moves to anon;
grant select on public.purchases, public.purchase_items to anon;
grant select on public.product_list, public.product_totals, public.purchase_list, public.stock_loss_months,
  public.order_money, public.finance_order_months to authenticated;
revoke execute on function public.record_stock(uuid, uuid, jsonb), public.receive_purchase(uuid, uuid, jsonb),
  public.undo_stock(uuid), public.settle_stock(uuid, jsonb, text, uuid), public.sync_products(uuid, jsonb, boolean) from public;
grant execute on function public.receive_purchase(uuid, uuid, jsonb), public.undo_stock(uuid) to authenticated;
grant execute on function public.record_stock(uuid, uuid, jsonb), public.settle_stock(uuid, jsonb, text, uuid),
  public.sync_products(uuid, jsonb, boolean) to authenticated, anon;

create policy "Owners manage their products" on public.products for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Owners manage their purchases" on public.purchases for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Owners manage their purchase items" on public.purchase_items for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Owners manage their stock moves" on public.stock_moves for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs manage products" on public.products for all to anon
  using ((select private.is_job())) with check ((select private.is_job()));
create policy "Jobs manage stock moves" on public.stock_moves for all to anon
  using ((select private.is_job())) with check ((select private.is_job()));
create policy "Jobs read purchases" on public.purchases for select to anon using ((select private.is_job()));
create policy "Jobs read purchase items" on public.purchase_items for select to anon using ((select private.is_job()));
