// Supabase Edge Function: stuurt een pushmelding naar host + keuken bij elke nieuwe bestelling.
// Wordt aangeroepen door een Database Webhook op klj_orders (INSERT). Zie PUSH-SETUP.md.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!;
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!;
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com';
const WEBHOOK_SECRET = Deno.env.get('WEBHOOK_SECRET'); // optioneel

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

// Zelfde tags als in de app, zodat een melding in de app en een pushmelding elkaar vervangen
// in plaats van dubbel te verschijnen.
const TAGS: Record<string, string> = { host: 'klj-new-order', kitchen: 'klj-kitchen-order' };

Deno.serve(async (req) => {
  if (WEBHOOK_SECRET && req.headers.get('x-webhook-secret') !== WEBHOOK_SECRET) {
    return new Response('unauthorized', { status: 401 });
  }

  const payload = await req.json().catch(() => null);
  if (!payload || payload.type !== 'INSERT' || payload.table !== 'klj_orders') {
    return new Response('ignored', { status: 200 });
  }
  const order = payload.record;
  if (!order || (order.status && order.status !== 'pending')) {
    return new Response('not pending', { status: 200 });
  }

  const { data: subs, error } = await supabase
    .from('klj_push_subscriptions')
    .select('id, role, station, endpoint, p256dh, auth')
    .eq('session_id', order.session_id)
    .in('role', ['host', 'kitchen']);
  if (error) return new Response(error.message, { status: 500 });

  const station = order.station === 'food' ? 'food' : 'drink';
  const stationLabel = station === 'food' ? 'eten' : 'drank';
  const body = `Tafel ${order.table_name} — ${order.waiter}`;
  const dead: string[] = [];

  // Een keuken krijgt enkel de bestellingen van zijn eigen station (drank of eten).
  const targets = (subs ?? []).filter((s) => s.role !== 'kitchen' || !s.station || s.station === station);

  await Promise.all(targets.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({
          title: `Nieuwe bestelling #${order.num} (${stationLabel})`,
          body,
          tag: TAGS[s.role] ?? 'klj-order',
          url: '/',
        }),
        { TTL: 120, urgency: 'high' },
      );
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.push(s.id); // toestel heeft zich uitgeschreven
    }
  }));

  if (dead.length) await supabase.from('klj_push_subscriptions').delete().in('id', dead);

  return new Response(JSON.stringify({ sent: targets.length - dead.length, removed: dead.length }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
