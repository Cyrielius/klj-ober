-- Keep order submissions idempotent when a request times out after the database
-- has already committed it. Existing rows remain unchanged (NULL client_order_id).
alter table public.klj_orders
  add column if not exists client_order_id text;

create unique index if not exists klj_orders_client_order_station_uq
  on public.klj_orders (session_id, client_order_id, station)
  where client_order_id is not null;
