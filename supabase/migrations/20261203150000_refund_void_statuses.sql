-- Shopify's payment states for cancelled / refunded orders.
alter type public.payment_status add value if not exists 'voided';
alter type public.payment_status add value if not exists 'refunded';
alter type public.payment_status add value if not exists 'partially_refunded';
