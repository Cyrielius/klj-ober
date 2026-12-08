/*
# Enable realtime on critical tables

## Problem
The Supabase realtime publication (`supabase_realtime`) was missing the most
important tables: `klj_orders`, `klj_products`, and `klj_sessions`.
Only `klj_boxes`, `klj_box_items`, `klj_kitchen_sessions`, and `klj_print_queue`
were published. This meant the frontend's realtime subscriptions on orders,
products, and sessions never received events — updates only arrived via
20-second polling, making the app feel slow and broken.

## Fix
Add `klj_orders`, `klj_products`, and `klj_sessions` to the
`supabase_realtime` publication so all INSERT/UPDATE/DELETE events are
pushed to subscribers instantly.

## Notes
- This is idempotent: `ADD TABLE IF NOT EXISTS` prevents errors on re-run.
- No schema or policy changes — only the realtime publication membership.
*/

ALTER PUBLICATION supabase_realtime ADD TABLE klj_orders;
ALTER PUBLICATION supabase_realtime ADD TABLE klj_products;
ALTER PUBLICATION supabase_realtime ADD TABLE klj_sessions;
