-- A delivery charge that was kept can still be sent back: choosing Refunded also takes it out of the cash book.
create or replace function private.record_bkash() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s public.finance_settings;
  today date := (now() at time zone 'Asia/Dhaka')::date;
  delta numeric := new.bkash_paid;
  refunded boolean := new.payment_status in ('refunded', 'delivery_paid');
  kept_back numeric := 0;  -- the delivery charge was kept at first, and is sent back after all
  e record;
begin
  if new.source not in ('shopify', 'chat', 'phone') then return new; end if;
  if tg_op = 'UPDATE' then
    delta := new.bkash_paid - old.bkash_paid;
    refunded := refunded and old.payment_status not in ('refunded', 'delivery_paid');
  end if;
  if tg_op = 'UPDATE' and old.payment_status = 'delivery_paid' and new.payment_status = 'refunded' then
    kept_back := greatest(old.bkash_kept - new.bkash_kept, 0);
  end if;
  if delta = 0 and not refunded and kept_back = 0 then return new; end if;
  select * into s from public.finance_settings where business_id = new.business_id;
  if s.bkash_account_id is null then return new; end if;
  if tg_op = 'INSERT' then today := (new.shopify_created_at at time zone 'Asia/Dhaka')::date; end if;
  if today < s.starts_on then return new; end if;

  if delta > 0 then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_payment', delta, s.bkash_account_id, new.id, new.order_number, true);
  elsif delta < 0 and new.payment_status = 'paid_bkash' then
    -- The order became cheaper than what was paid, so the difference is sent back.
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

  if refunded and tg_op = 'UPDATE' and new.bkash_paid > new.bkash_kept then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', new.bkash_paid - new.bkash_kept, s.bkash_account_id, new.id, new.order_number, true);
  end if;
  if kept_back > 0 then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', kept_back, s.bkash_account_id, new.id, new.order_number, true);
  end if;
  return new;
end;
$$;
