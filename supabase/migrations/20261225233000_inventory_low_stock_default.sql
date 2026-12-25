-- Most products are kept in ones and twos, so warn at the last piece.
alter table public.products alter column low_stock_at set default 1;
update public.products set low_stock_at = 1 where low_stock_at = 2;
