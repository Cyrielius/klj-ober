import { supabase } from './supabase';
import type { Session, Product, TableConfig, Order, OrderItem, OrderStatus, KitchenSession, KitchenWorker, Box, BoxItem } from './types';
import { addPending, isNetworkError, loadPending, removePending } from './offline';
import { uid, vakjesFor, splitItems, expandBoxItems } from './utils';

// ---- Sessions ----

type SessionResult = { ok?: boolean; error?: string; session?: Session };

export async function createSession(eventName: string): Promise<Session> {
  const { data, error } = await supabase.rpc('klj_create_session', { p_event_name: eventName });
  if (error) throw error;
  const result = data as SessionResult | null;
  if (!result?.ok || !result.session) throw new Error(result?.error || 'Kon sessie niet aanmaken.');
  return result.session;
}

export async function joinSession(
  code: string,
  pin: string,
  role: 'host' | 'waiter' | 'kitchen',
  name: string,
): Promise<{ session?: Session; error?: string }> {
  const { data, error } = await supabase.rpc('klj_join_session', {
    p_code: code,
    p_pin: pin,
    p_role: role,
    p_name: name,
  });
  if (error) return { error: error.message };
  const result = data as SessionResult | null;
  if (!result?.ok || !result.session) return { error: result?.error || 'Verbinden mislukt.' };
  return { session: result.session };
}

/** The PIN is stored outside the readable tables; only a host member can ask for it. */
export async function getSessionPin(sessionId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('klj_get_session_pin', { p_session_id: sessionId });
  if (error) throw error;
  return (data as string | null) ?? null;
}

export async function getSessionByCode(code: string): Promise<Session | null> {
  const { data, error } = await supabase
    .from('klj_sessions')
    .select('*')
    .eq('code', code)
    .maybeSingle();
  if (error) throw error;
  return data as Session | null;
}

export async function updateSession(id: string, patch: Partial<Session>): Promise<void> {
  const { error } = await supabase.from('klj_sessions').update(patch).eq('id', id);
  if (error) throw error;
}

// ---- Products ----

export async function fetchProducts(sessionId: string): Promise<Product[]> {
  const { data, error } = await supabase
    .from('klj_products')
    .select('*')
    .eq('session_id', sessionId)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data || []) as Product[];
}

export async function upsertProduct(p: Partial<Product> & { session_id: string }): Promise<Product> {
  const payload: Record<string, unknown> = { ...p };
  if (p.availability) {
    payload.available = p.availability === 'available';
  }
  if (p.id) {
    const { data, error } = await supabase.from('klj_products').update(payload).eq('id', p.id).select().single();
    if (error) throw error;
    return data as Product;
  }
  const { data, error } = await supabase
    .from('klj_products')
    .insert({ ...payload, sort_order: p.sort_order ?? 0 })
    .select()
    .single();
  if (error) throw error;
  return data as Product;
}

export async function deleteProduct(id: string): Promise<void> {
  const { error } = await supabase.from('klj_products').delete().eq('id', id);
  if (error) throw error;
}

export async function reorderProducts(ids: string[]): Promise<void> {
  const results = await Promise.all(ids.map((id, i) =>
    supabase.from('klj_products').update({ sort_order: i }).eq('id', id),
  ));
  const failed = results.find((result) => result.error);
  if (failed?.error) throw failed.error;
}

// ---- Tables (legacy, kept for backward compat) ----

export async function fetchTables(sessionId: string): Promise<TableConfig[]> {
  const { data, error } = await supabase
    .from('klj_tables')
    .select('*')
    .eq('session_id', sessionId)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return (data || []) as TableConfig[];
}

export async function upsertTable(t: Partial<TableConfig> & { session_id: string }): Promise<TableConfig> {
  if (t.id) {
    const { data, error } = await supabase.from('klj_tables').update(t).eq('id', t.id).select().single();
    if (error) throw error;
    return data as TableConfig;
  }
  const { data, error } = await supabase
    .from('klj_tables')
    .insert({ ...t, sort_order: t.sort_order ?? 0 })
    .select()
    .single();
  if (error) throw error;
  return data as TableConfig;
}

export async function deleteTable(id: string): Promise<void> {
  const { error } = await supabase.from('klj_tables').delete().eq('id', id);
  if (error) throw error;
}

// ---- Orders ----

/** Oude bestellingen kunnen nog de status 'done' hebben (vorige workflow); die telt als afgerond. */
const normalizeOrder = (row: Order): Order => ((row.status as string) === 'done' ? { ...row, status: 'completed' } : row);

export async function fetchOrders(sessionId: string): Promise<Order[]> {
  const { data, error } = await supabase
    .from('klj_orders')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return ((data || []) as Order[]).map(normalizeOrder);
}

/**
 * Zet één bestelling in de database. Bevat de bestelling drank én eten, dan worden het twee
 * rijen met hetzelfde bestelnummer en dezelfde group_id: één per keuken.
 */
async function insertOrderRows(args: {
  sessionId: string;
  num: number;
  tableName: string;
  waiter: string;
  items: OrderItem[];
  note?: string | null;
  vakjeValue?: number | null;
  fallbackVakjes?: number;
  clientOrderId: string;
  completeOnSync?: boolean;
}): Promise<Order[]> {
  // Boxen worden losse producten voor de keuken (met de korting verwerkt in de prijs)
  const parts = splitItems(expandBoxItems(args.items, args.vakjeValue));
  const groupId = crypto.randomUUID();
  const completedAt = args.completeOnSync ? new Date().toISOString() : null;
  const rows = parts.map((p, idx) => ({
    session_id: args.sessionId,
    num: args.num,
    table_name: args.tableName,
    waiter: args.waiter,
    items: p.items,
    total: p.items.reduce((s, i) => s + i.price * i.qty, 0),
    vakjes: args.vakjeValue != null
      ? Math.round(p.items.reduce((s, i) => s + vakjesFor(i.price, args.vakjeValue as number, i.vakjes_override) * i.qty, 0))
      : (idx === 0 ? args.fallbackVakjes ?? 0 : 0),
    note: args.note || null,
    status: args.completeOnSync ? 'completed' : 'pending',
    completed_at: completedAt,
    picked_up_at: completedAt,
    station: p.station,
    group_id: groupId,
    client_order_id: args.clientOrderId,
  }));
  const { data, error } = await supabase.from('klj_orders').insert(rows).select();
  if (error) {
    // The server may have committed the insert even if its response was lost.
    // The unique client id lets a retry return the committed rows, not duplicate them.
    if (error.code === '23505') {
      const { data: existing, error: lookupError } = await supabase
        .from('klj_orders')
        .select('*')
        .eq('session_id', args.sessionId)
        .eq('client_order_id', args.clientOrderId)
        .order('station', { ascending: true });
      if (lookupError) throw lookupError;
      if (existing?.length) return existing as Order[];
    }
    throw error;
  }
  const inserted = (data || []) as Order[];
  await supabase.from('klj_order_events').insert(inserted.map((o) => ({
    order_id: o.id,
    session_id: args.sessionId,
    event_type: 'created',
    waiter: args.waiter,
    detail: `Bestelling #${args.num} aangemaakt (${o.station === 'food' ? 'eten' : 'drank'}, ${o.items.length} regels)`,
  })));
  return inserted;
}

export async function createOrder(
  sessionId: string,
  tableName: string,
  waiter: string,
  items: OrderItem[],
  vakjeValue: number,
  note?: string,
  clientOrderId = uid(),
  completeOnSync = false,
): Promise<Order> {
  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const vakjes = items.reduce((s, i) => s + vakjesFor(i.price, vakjeValue, i.vakjes_override) * i.qty, 0);
  const pendingOrder = {
    local_id: clientOrderId,
    session_id: sessionId,
    table_name: tableName,
    waiter,
    items,
    total,
    vakjes,
    vakje_value: vakjeValue,
    complete_on_sync: completeOnSync,
    note: note || null,
    created_at: new Date().toISOString(),
  };
  const localOrder = (): Order => ({
    id: `local-${clientOrderId}`,
    session_id: sessionId,
    num: 0,
    table_name: tableName,
    waiter,
    items,
    total,
    vakjes,
    note: note || null,
    status: completeOnSync ? 'completed' : 'pending',
    ...(completeOnSync ? { completed_at: pendingOrder.created_at, picked_up_at: pendingOrder.created_at } : {}),
    created_at: pendingOrder.created_at,
    updated_at: pendingOrder.created_at,
  } as Order);

  // Offline path: queue locally, sync later (splitsen gebeurt bij het synchroniseren).
  if (!navigator.onLine) {
    addPending(pendingOrder);
    return localOrder();
  }

  try {
    // If a previous request timed out after commit, return that order on retry.
    const { data: existing, error: existingError } = await supabase
      .from('klj_orders')
      .select('*')
      .eq('session_id', sessionId)
      .eq('client_order_id', clientOrderId)
      .order('station', { ascending: true });
    if (existingError) throw existingError;
    if (existing?.length) return (existing as Order[])[0];

    // Evenement al afgesloten? Dan geen nieuwe bestellingen meer.
    const { data: sess, error: sessionError } = await supabase
      .from('klj_sessions')
      .select('closed_at')
      .eq('id', sessionId)
      .maybeSingle();
    if (sessionError) throw sessionError;
    if (sess?.closed_at) throw new Error('Het evenement is afgesloten. Vraag de host om het te heropenen.');

    // Claim the next order number atomically via RPC.
    const { data: num, error: numErr } = await supabase.rpc('klj_claim_order_num', { p_session_id: sessionId });
    if (numErr) throw numErr;

    const rows = await insertOrderRows({ sessionId, num, tableName, waiter, items, note, vakjeValue, clientOrderId });
    return rows[0];
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    // A request can fail after reaching Supabase. Reusing the same client id means
    // reconnect sync will either find the committed order or create it once.
    addPending(pendingOrder);
    return localOrder();
  }
}

/** Zet alle delen (drank + eten) van één bestelling tegelijk op een status. */
export async function updateGroupStatus(groupId: string, status: OrderStatus, sessionId: string): Promise<void> {
  const { data, error } = await supabase.from('klj_orders').select('id').eq('group_id', groupId);
  if (error) throw error;
  if (!data?.length) throw new Error('De bestelling bestaat niet meer of kan niet worden bijgewerkt.');
  await Promise.all((data || []).map((r: { id: string }) => updateOrderStatus(r.id, status, undefined, sessionId)));
}

/** Haal een bestelling op inclusief het andere deel (voor één gezamenlijke bon). */
export async function fetchOrderWithSiblings(orderId: string): Promise<Order[]> {
  const { data: order } = await supabase.from('klj_orders').select('*').eq('id', orderId).maybeSingle();
  if (!order) return [];
  const { data } = await supabase.from('klj_orders').select('*').eq('group_id', (order as Order).group_id ?? orderId);
  const rows = ((data && data.length ? data : [order]) as Order[]);
  return rows.map(normalizeOrder);
}

/** Start, stop of rond een timer (eten-keuken) af op één bestelregel. */
export async function setItemTimer(
  orderId: string,
  itemIndex: number,
  patch: { timer_ends_at: string | null; timer_done: boolean },
): Promise<void> {
  const { data: order, error } = await supabase.from('klj_orders').select('items').eq('id', orderId).maybeSingle();
  if (error) throw error;
  if (!order?.items) return;
  const items = (order.items as OrderItem[]).map((it, i) => (i === itemIndex ? { ...it, ...patch } : it));
  const { error: ue } = await supabase.from('klj_orders').update({ items, updated_at: new Date().toISOString() }).eq('id', orderId);
  if (ue) throw ue;
}

export async function updateOrderStatus(
  id: string,
  status: OrderStatus,
  reason?: string,
  sessionId?: string,
): Promise<void> {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status, updated_at: now };
  if (reason) patch.cancel_reason = reason;
  if (status === 'completed') {
    // De keuken (of de ober die de keuken overslaat) rondt de bestelling af.
    patch.completed_at = now;
    patch.picked_up_at = now;
  } else {
    patch.completed_at = null;
    patch.picked_up_at = null;
  }
  // Claim vrijgeven zodra bestelling afgerond of geannuleerd is (geen spookclaims)
  if (status === 'completed' || status === 'cancelled') {
    patch.kitchen_claimed_by = null;
    patch.kitchen_claimed_session_id = null;
    patch.kitchen_claimed_at = null;
  }

  const { error } = await supabase.from('klj_orders').update(patch).eq('id', id);
  if (error) throw error;

  // Log event
  let sid = sessionId;
  if (!sid) {
    const { data } = await supabase.from('klj_orders').select('session_id').eq('id', id).maybeSingle();
    sid = data?.session_id;
  }
  await supabase.from('klj_order_events').insert({
    order_id: id,
    session_id: sid,
    event_type: status,
    detail: reason || `Status gewijzigd naar ${status}`,
  });
}

export async function updateOrder(id: string, patch: Partial<Order>): Promise<void> {
  const { error } = await supabase
    .from('klj_orders')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

// ---- Sync pending orders ----
let _syncingPromise: Promise<number> | null = null;

export function syncPendingOrders(): Promise<number> {
  if (_syncingPromise) return _syncingPromise;
  _syncingPromise = (async () => {
    const pending = loadPending();
    let synced = 0;
    for (const p of pending) {
      try {
        const { data: existing, error: existingError } = await supabase
          .from('klj_orders')
          .select('id')
          .eq('session_id', p.session_id)
          .eq('client_order_id', p.local_id);
        if (existingError) throw existingError;
        if (existing?.length) {
          removePending(p.local_id);
          synced++;
          continue;
        }

        const { data: sess, error: sessionError } = await supabase.from('klj_sessions').select('closed_at').eq('id', p.session_id).maybeSingle();
        if (sessionError) throw sessionError;
        if (sess?.closed_at) continue; // afgesloten evenement: niet meer versturen, de host kan heropenen
        const { data: num, error: numErr } = await supabase.rpc('klj_claim_order_num', { p_session_id: p.session_id });
        if (numErr) throw numErr;
        await insertOrderRows({
          sessionId: p.session_id,
          num,
          tableName: p.table_name,
          waiter: p.waiter,
          items: p.items,
          note: p.note,
          vakjeValue: p.vakje_value ?? null,
          fallbackVakjes: p.vakjes,
          clientOrderId: p.local_id,
          completeOnSync: p.complete_on_sync === true,
        });
        removePending(p.local_id);
        synced++;
      } catch {
        // keep retrying remaining orders
      }
    }
    return synced;
  })().finally(() => { _syncingPromise = null; });
  return _syncingPromise;
}

// ---- Kitchen sessions & claims ----

export async function fetchKitchenSessions(sessionId: string): Promise<KitchenSession[]> {
  const { data, error } = await supabase
    .from('klj_kitchen_sessions')
    .select('*')
    .eq('session_id', sessionId);
  if (error) throw error;
  return (data || []) as KitchenSession[];
}

export async function upsertKitchenSession(
  sessionId: string,
  workerSessionId: string,
  name: string,
  currentOrderId?: string | null,
): Promise<void> {
  const { error } = await supabase
    .from('klj_kitchen_sessions')
    .upsert({
      session_id: sessionId,
      worker_session_id: workerSessionId,
      name,
      current_order_id: currentOrderId ?? null,
      last_heartbeat_at: new Date().toISOString(),
    }, { onConflict: 'worker_session_id' });
  if (error) throw error;
}

export async function heartbeatKitchenSession(workerSessionId: string, currentOrderId?: string | null): Promise<void> {
  const patch: Record<string, unknown> = { last_heartbeat_at: new Date().toISOString() };
  if (currentOrderId !== undefined) patch.current_order_id = currentOrderId;
  await supabase.from('klj_kitchen_sessions').update(patch).eq('worker_session_id', workerSessionId);
}

/**
 * Claim een bestelling voor een keukenmedewerker (of neem over na bevestiging).
 * Verwijdert eerst vorige claim van deze medewerker op andere bestellingen.
 * Geeft { ok: false, claimedBy } terug als een andere actieve medewerker de bestelling al claimde.
 */
export async function claimOrder(
  sessionId: string,
  orderId: string,
  workerSessionId: string,
  name: string,
  force: boolean,
): Promise<{ ok: boolean; claimedBy?: string }> {
  const now = new Date().toISOString();

  // 1) Controleren of de bestelling nog bestaat, nog 'pending' is, en wie ze geclaimd heeft
  const { data: existing, error: existingError } = await supabase
    .from('klj_orders')
    .select('status, kitchen_claimed_by, kitchen_claimed_session_id')
    .eq('id', orderId)
    .maybeSingle();
  if (existingError) throw existingError;
  if (!existing || existing.status !== 'pending') return { ok: false };

  // Een claim van iemand anders (niet deze medewerker) kan enkel overgenomen worden als
  // die medewerker niet meer actief is, of met force (na bevestiging).
  const otherSession = existing.kitchen_claimed_session_id && existing.kitchen_claimed_session_id !== workerSessionId
    ? String(existing.kitchen_claimed_session_id)
    : null;
  if (otherSession && !force) {
    const { data: ks } = await supabase
      .from('klj_kitchen_sessions')
      .select('last_heartbeat_at, name')
      .eq('worker_session_id', otherSession)
      .maybeSingle();
    if (ks) {
      const age = Date.now() - new Date(ks.last_heartbeat_at).getTime();
      if (age < 15000) {
        return { ok: false, claimedBy: ks.name ?? 'andere keukenmedewerker' };
      }
    }
  }

  // 2) Atomair claimen: enkel als de bestelling nog pending is én (zonder force) nog vrij is,
  //    van deze medewerker is, of een verlopen claim van de hierboven gecontroleerde medewerker is.
  //    Zo kan een gelijktijdige claim van een collega nooit stil overschreven worden.
  const allowedClaims = [
    'kitchen_claimed_session_id.is.null',
    `kitchen_claimed_session_id.eq.${workerSessionId}`,
    ...(otherSession ? [`kitchen_claimed_session_id.eq.${otherSession}`] : []),
  ].join(',');
  let query = supabase
    .from('klj_orders')
    .update({ kitchen_claimed_by: name, kitchen_claimed_session_id: workerSessionId, kitchen_claimed_at: now, updated_at: now })
    .eq('id', orderId)
    .eq('status', 'pending');
  if (!force) query = query.or(allowedClaims);
  const { data: claimed, error } = await query.select('id');
  if (error) throw error;
  if (!claimed || claimed.length === 0) return { ok: false };

  // 3) Pas nu de vorige bestelling van deze medewerker vrijgeven
  await supabase
    .from('klj_orders')
    .update({ kitchen_claimed_by: null, kitchen_claimed_session_id: null, kitchen_claimed_at: null, updated_at: now })
    .eq('kitchen_claimed_session_id', workerSessionId)
    .neq('id', orderId);

  // current_order_id op sessie zetten
  await supabase
    .from('klj_kitchen_sessions')
    .update({ current_order_id: orderId, last_heartbeat_at: now })
    .eq('worker_session_id', workerSessionId);

  return { ok: true };
}

/**
 * Geef de claim van een keukenmedewerker vrij (zonder de bestelling aan te raken).
 */
export async function releaseClaim(workerSessionId: string): Promise<void> {
  const now = new Date().toISOString();
  await supabase
    .from('klj_orders')
    .update({ kitchen_claimed_by: null, kitchen_claimed_session_id: null, kitchen_claimed_at: null, updated_at: now })
    .eq('kitchen_claimed_session_id', workerSessionId);
  await supabase
    .from('klj_kitchen_sessions')
    .update({ current_order_id: null })
    .eq('worker_session_id', workerSessionId);
}

/**
 * Verwijder een keukensessie + vrijgeven claim (bij verlaten scherm).
 */
export async function removeKitchenSession(workerSessionId: string): Promise<void> {
  await releaseClaim(workerSessionId);
  await supabase
    .from('klj_kitchen_sessions')
    .delete()
    .eq('worker_session_id', workerSessionId);
}

/**
 * Ruim verlopen claims op (server-side back-up tegen spookclaims).
 */
export async function cleanupStaleClaims(): Promise<void> {
  await supabase.rpc('klj_cleanup_stale_kitchen_claims', { max_age_seconds: 15 });
}

// ---- Print queue (keuken -> host PC) ----

export async function requestPrint(sessionId: string, orderId: string, orderNum: number, requestedBy: string): Promise<void> {
  await supabase.from('klj_print_queue').insert({
    session_id: sessionId,
    order_id: orderId,
    order_num: orderNum,
    requested_by: requestedBy,
  });
}

export async function fetchPrintQueue(sessionId: string): Promise<{ id: string; order_id: string; order_num: number; requested_by: string }[]> {
  const { data, error } = await supabase
    .from('klj_print_queue')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []) as { id: string; order_id: string; order_num: number; requested_by: string }[];
}

export async function deletePrintJob(id: string): Promise<void> {
  await supabase.from('klj_print_queue').delete().eq('id', id);
}

// ---- Meedoen (join) feature ----

export async function requestJoinOrder(
  orderId: string,
  workerName: string,
  workerSessionId: string,
): Promise<void> {
  await supabase.from('klj_orders').update({
    join_request_by: workerName,
    join_request_session_id: workerSessionId,
    join_request_at: new Date().toISOString(),
  }).eq('id', orderId);
}

export async function acceptJoinRequest(orderId: string, workerName: string): Promise<void> {
  const { data: order } = await supabase
    .from('klj_orders')
    .select('kitchen_joined_by')
    .eq('id', orderId)
    .maybeSingle();
  const joined = (order?.kitchen_joined_by as string[]) || [];
  if (!joined.includes(workerName)) joined.push(workerName);
  await supabase.from('klj_orders').update({
    kitchen_joined_by: joined,
    join_request_by: null,
    join_request_session_id: null,
    join_request_at: null,
  }).eq('id', orderId);
}

export async function declineJoinRequest(orderId: string): Promise<void> {
  await supabase.from('klj_orders').update({
    join_request_by: null,
    join_request_session_id: null,
    join_request_at: null,
  }).eq('id', orderId);
}

export async function leaveJoinedOrder(orderId: string, workerName: string): Promise<void> {
  const { data: order } = await supabase
    .from('klj_orders')
    .select('kitchen_joined_by')
    .eq('id', orderId)
    .maybeSingle();
  const joined = ((order?.kitchen_joined_by as string[]) || []).filter((n) => n !== workerName);
  await supabase.from('klj_orders').update({
    kitchen_joined_by: joined,
  }).eq('id', orderId);
}

// ---- Boxen (product bundles) ----

export async function fetchBoxes(sessionId: string): Promise<(Box & { box_items: (BoxItem & { product: Product })[] })[]> {
  const { data, error } = await supabase
    .from('klj_boxes')
    .select('*, klj_box_items(*, product:klj_products(*))')
    .eq('session_id', sessionId)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  const raw = (data || []) as (Box & { klj_box_items?: (BoxItem & { product?: Product })[] })[];
  return raw.map((b) => ({ ...b, box_items: (b.klj_box_items || []) as (BoxItem & { product: Product })[] }));
}

export async function createBox(sessionId: string, name: string, productIds: { product_id: string; quantity: number }[], discount: number = 0): Promise<Box> {
  const { data: box, error } = await supabase
    .from('klj_boxes')
    .insert({ session_id: sessionId, name, discount })
    .select()
    .single();
  if (error) throw error;
  if (productIds.length > 0) {
    const items = productIds.map((p) => ({ box_id: box.id, product_id: p.product_id, quantity: p.quantity }));
    const { error: ie } = await supabase.from('klj_box_items').insert(items);
    if (ie) throw ie;
  }
  return box as Box;
}

export async function deleteBox(id: string): Promise<void> {
  const { error } = await supabase.from('klj_boxes').delete().eq('id', id);
  if (error) throw error;
}

// ---- Kitchen workers (manually managed staff for task auto-assignment) ----

export async function fetchKitchenWorkers(sessionId: string): Promise<KitchenWorker[]> {
  const { data, error } = await supabase
    .from('klj_kitchen_workers')
    .select('*')
    .eq('session_id', sessionId)
    .order('name', { ascending: true });
  if (error) return [];
  return (data || []) as KitchenWorker[];
}

export async function addKitchenWorker(sessionId: string, name: string): Promise<void> {
  await supabase.from('klj_kitchen_workers').insert({ session_id: sessionId, name: name.trim() });
}

export async function deleteKitchenWorker(id: string): Promise<void> {
  await supabase.from('klj_kitchen_workers').delete().eq('id', id);
}

export async function setKitchenWorkerWorking(id: string, isWorking: boolean, station: 'drink' | 'food' = 'drink'): Promise<void> {
  await supabase.from('klj_kitchen_workers').update(station === 'food' ? { is_working_food: isWorking } : { is_working: isWorking }).eq('id', id);
}

// ---- Order item assignment (kitchen task distribution) ----

/**
 * Wijs meerdere regels van één bestelling in EEN keer toe (op index).
 *
 * Belangrijk: de items staan als één jsonb-array in klj_orders. Elke toewijzing is dus
 * een "lees hele array -> pas 1 regel aan -> schrijf hele array terug". Als je dat
 * parallel voor meerdere regels doet (Promise.all) overschrijven ze elkaar (lost update)
 * en blijven er regels zonder naam staan. Daarom: 1 read, alle wijzigingen toepassen, 1 write.
 *
 * `assignments`: { [itemIndex]: werkerNaam | null }
 */
export async function assignOrderItems(orderId: string, assignments: Record<number, string | null>): Promise<void> {
  if (Object.keys(assignments).length === 0) return;
  const { data: order, error } = await supabase
    .from('klj_orders')
    .select('items')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw error;
  if (!order?.items) return;
  const items = (order.items as OrderItem[]).map((it, i) =>
    Object.prototype.hasOwnProperty.call(assignments, i) ? { ...it, assigned_to: assignments[i] } : it,
  );
  const { error: ue } = await supabase
    .from('klj_orders')
    .update({ items, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  if (ue) throw ue;
}

export async function assignOrderItem(orderId: string, itemIndex: number, workerName: string | null): Promise<void> {
  await assignOrderItems(orderId, { [itemIndex]: workerName });
}
