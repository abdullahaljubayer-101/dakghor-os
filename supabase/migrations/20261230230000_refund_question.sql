-- Refunded in Shopify before it was delivered, but not cancelled: the user says what happens to the order.
alter table public.orders
  add column refund_asked numeric not null default 0 check (refund_asked >= 0),
  add column refund_replaced numeric not null default 0 check (refund_replaced >= 0);
comment on column public.orders.refund_asked is 'Refunded in Shopify, and the user has not said yet what that means for the order.';
comment on column public.orders.refund_replaced is
  'Refunded in Shopify, and the rider collects it instead. Shopify takes no new payment on a refunded order, so it keeps showing it as refunded.';

create or replace function private.record_bkash()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.finance_settings;
  today date := (now() at time zone 'Asia/Dhaka')::date;
  delta numeric := new.bkash_paid;
  refunded boolean := new.payment_status in ('refunded', 'delivery_paid') and new.order_status = 'cancelled';
  rest numeric;  -- what a cancelled order sends back, without what was sent back before
  kept_back numeric := 0;  -- the delivery charge was kept at first, and is sent back after all
  after_delivery numeric := 0;
  e record;
begin
  if new.source not in ('shopify', 'chat', 'phone') then return new; end if;
  if tg_op = 'UPDATE' then
    delta := new.bkash_paid - old.bkash_paid;
    refunded := refunded and old.payment_status not in ('refunded', 'delivery_paid');
    after_delivery := greatest(new.refunded - old.refunded, 0);
  end if;
  if tg_op = 'UPDATE' and old.payment_status = 'delivery_paid' and new.payment_status = 'refunded' then
    kept_back := greatest(old.bkash_kept - new.bkash_kept, 0);
  end if;
  if delta = 0 and not refunded and kept_back = 0 and after_delivery = 0 then return new; end if;
  select * into s from public.finance_settings where business_id = new.business_id;
  if s.bkash_account_id is null then return new; end if;
  if tg_op = 'INSERT' then today := (new.shopify_created_at at time zone 'Asia/Dhaka')::date; end if;
  if today < s.starts_on then return new; end if;

  if delta > 0 then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_payment', delta, s.bkash_account_id, new.id, new.order_number, true);
  elsif delta < 0 and (new.payment_status = 'paid_bkash' or (tg_op = 'UPDATE' and new.refund_replaced > old.refund_replaced)) then
    -- The order became cheaper than what was paid, or the rider collects it instead, so the difference is sent back.
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', -delta, s.bkash_account_id, new.id, new.order_number, true);
  elsif delta < 0 then
    -- It was written down by mistake: take it out again, newest first.
    delta := -delta;
    for e in select id, amount from public.finance_entries
      where order_id = new.id and kind = 'order_payment' and auto order by created_at desc, id for update
    loop
      exit when delta <= 0;
      if e.amount <= delta then delete from public.finance_entries where id = e.id;
      else update public.finance_entries set amount = e.amount - delta where id = e.id; end if;
      delta := delta - e.amount;
    end loop;
  end if;

  if tg_op = 'UPDATE' then rest := new.bkash_paid - new.bkash_kept - greatest(old.refunded, new.refunded); end if;
  if refunded and tg_op = 'UPDATE' and rest > 0 then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', rest, s.bkash_account_id, new.id, new.order_number, true);
  end if;
  if kept_back + after_delivery > 0 then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', kept_back + after_delivery, s.bkash_account_id, new.id, new.order_number, true);
  end if;
  return new;
end;
$function$;

