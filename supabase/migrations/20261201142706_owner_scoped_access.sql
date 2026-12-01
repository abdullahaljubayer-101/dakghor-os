-- The app runs as the signed-in user, so owners get full access to their own rows (RLS scopes it).
grant select, update on public.businesses to authenticated;
revoke update (owner_id, id, created_at) on public.businesses from authenticated;
grant select, insert, update on public.orders to authenticated;
grant select, insert, update on public.business_secrets to authenticated;

create policy "Owners insert their orders" on public.orders
  for insert to authenticated with check (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  );

create policy "Owners read their secrets" on public.business_secrets
  for select to authenticated using (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  );
create policy "Owners insert their secrets" on public.business_secrets
  for insert to authenticated with check (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  );
create policy "Owners update their secrets" on public.business_secrets
  for update to authenticated using (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  ) with check (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  );

create index orders_business_number_idx on public.orders (business_id, order_number);
