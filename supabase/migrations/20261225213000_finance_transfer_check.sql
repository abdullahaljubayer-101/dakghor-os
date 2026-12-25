-- The old rule compared two empty accounts as "the same", which refused every reserve entry.
alter table public.finance_entries drop constraint finance_entries_check2;
alter table public.finance_entries add constraint finance_entries_transfer_check
  check ((kind = 'transfer') = (to_account_id is not null) and (to_account_id is null or to_account_id <> account_id));
