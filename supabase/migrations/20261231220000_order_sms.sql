-- SMS go out through Green Web. Its token is stored encrypted, like the other keys.
alter table public.businesses add column greenweb_connected boolean not null default false;
alter table public.business_secrets add column greenweb_token text;

-- When a message was switched on: orders from before that moment don't get it.
alter table public.notification_settings add column enabled_at timestamptz;

-- An order is placed once, so its customer hears about it once, no matter how often Shopify repeats itself.
create unique index messages_order_placed_once on public.messages (order_id, channel)
  where event = 'order_placed' and not is_test;
