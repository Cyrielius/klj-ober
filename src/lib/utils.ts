import type { OrderStatus, SoundType, Order, OrderItem, Product, Station } from './types';

/** Leesbare fouttekst uit een onbekende throw (Error, string of iets anders). */
export function errorMessage(error: unknown, fallback = 'onbekende fout'): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
}

export function fmtEUR(n: number): string {
  return new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n);
}

export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
}

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString('nl-BE', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

export function waitMinutes(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
}

// Wachttijd in minuten, bevroren op het tijdstip dat de bestelling klaar/afgerond/geannuleerd werd.
export function waitMinutesFrozen(order: { created_at: string; completed_at?: string | null; picked_up_at?: string | null; updated_at?: string | null; status?: string }): number {
  const freeze = order.picked_up_at || order.completed_at || (order.status === 'cancelled' ? order.updated_at : null);
  const end = freeze ? new Date(freeze).getTime() : Date.now();
  return Math.max(0, Math.floor((end - new Date(order.created_at).getTime()) / 60000));
}

export function waitSeconds(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
}

export function genCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function genPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function vakjesFor(price: number, vakjeValue: number, override?: number | null): number {
  if (override != null && override >= 0) return override;
  if (vakjeValue <= 0) return 0;
  return Math.round(price / vakjeValue);
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// Status labels
export function statusLabel(status: OrderStatus): string {
  switch (status) {
    case 'pending': return 'Verzonden';
    case 'completed': return 'Afgerond';
    case 'cancelled': return 'Geannuleerd';
  }
}

// Volgende status: de keuken rondt af (pending -> completed). De ober kan altijd
// doorzetten (noodoplossing als de keuken het vergeet), bij 'pending' = keuken overslaan.
export function nextStatus(status: OrderStatus): OrderStatus | null {
  if (status === 'pending') return 'completed';
  return null;
}

// Vorige status (één stap terug)
export function prevStatus(status: OrderStatus): OrderStatus | null {
  if (status === 'completed') return 'pending';
  return null;
}

// Label van de knop om door te zetten
export function advanceLabel(status: OrderStatus): string {
  if (status === 'pending') return 'Keuken overslaan';
  return '';
}

// Label van de terugzet-knop
export function revertLabel(status: OrderStatus): string {
  if (status === 'completed') return 'Terug naar Verzonden';
  return '';
}

// Play a notification sound based on session config
// Browsers blokkeren Web Audio zonder gebruikersinteractie. We maken één gedeelde
// AudioContext en "unlocken" hem bij tikken/klikken, en na elke tabwissel.
let _audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (_audioCtx) return _audioCtx;
  try {
    _audioCtx = new (window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)();
  } catch { /* ignore */ }
  return _audioCtx;
}

export function unlockAudio() {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  try {
    // Stil buffertje afspelen: dit is wat iOS/Safari écht ontgrendelt.
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start(0);
  } catch { /* ignore */ }
}

export function isAudioUnlocked(): boolean {
  return _audioCtx?.state === 'running';
}

// Cache gedecodeerde custom audio buffers per URL (decode is duur)
const _audioBuffers = new Map<string, AudioBuffer>();
const _audioLoading = new Map<string, Promise<AudioBuffer | null>>();

/** Download + decodeer een eigen geluid alvast, zodat het meteen speelt bij de eerste bestelling. */
export function preloadSound(url?: string | null): Promise<AudioBuffer | null> {
  if (!url) return Promise.resolve(null);
  const cached = _audioBuffers.get(url);
  if (cached) return Promise.resolve(cached);
  const running = _audioLoading.get(url);
  if (running) return running;
  const ctx = getCtx();
  if (!ctx) return Promise.resolve(null);
  const job = (async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const ab = await res.arrayBuffer();
      const buf = await ctx.decodeAudioData(ab);
      _audioBuffers.set(url, buf);
      return buf;
    } catch {
      return null;
    } finally {
      _audioLoading.delete(url);
    }
  })();
  _audioLoading.set(url, job);
  return job;
}

/** Probeert een eigen geluids-URL via een gewoon Audio-element af te spelen (vangt decodeAudioData-problemen op). */
async function playAudioElement(url: string): Promise<boolean> {
  try {
    const a = new Audio(url);
    a.volume = 1.0;
    await a.play();
    return true;
  } catch {
    return false;
  }
}

/** Korte piep via een gewoon audio-element, voor als Web Audio nog geblokkeerd is. */
let _fallbackUrl: string | null = null;
function playFallbackBeep() {
  try {
    if (!_fallbackUrl) {
      const rate = 8000, secs = 0.35, n = Math.floor(rate * secs);
      const buf = new ArrayBuffer(44 + n * 2);
      const v = new DataView(buf);
      const w = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      w(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 880 * i) / rate) * 12000 * (1 - i / n), true);
      _fallbackUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    }
    void new Audio(_fallbackUrl).play().catch(() => {});
  } catch { /* ignore */ }
}

export async function playNotificationSound(soundType: SoundType, soundUrl?: string | null) {
  const ctx = getCtx();
  if (!ctx) {
    if (soundType === 'custom' && soundUrl) await playAudioElement(soundUrl);
    return;
  }

  // Resume if suspended (can happen after tab switches / screen lock)
  if (ctx.state !== 'running') {
    await ctx.resume().catch(() => {});
  }

  if (soundType === 'custom' && soundUrl) {
    if (ctx.state === 'running') {
      const buffer = await preloadSound(soundUrl);
      if (buffer) {
        try {
          const src = ctx.createBufferSource();
          const g = ctx.createGain();
          src.buffer = buffer;
          src.connect(g); g.connect(ctx.destination);
          g.gain.value = 1.0;
          src.start();
          return;
        } catch { /* probeer Audio-element fallback */ }
      }
    }
    if (await playAudioElement(soundUrl)) return;
  }

  // Draait de context nog niet (geen tik gehad), probeer dan een gewoon audio-element als noodoplossing
  if (ctx.state !== 'running') { playFallbackBeep(); return; }

  try {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.connect(ctx.destination);
    master.gain.value = 1.0;

    if (soundType === 'chime') {
      [523, 659, 784].forEach((freq, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.connect(g); g.connect(master);
        o.frequency.value = freq;
        o.type = 'sine';
        const start = now + i * 0.15;
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(0.3, start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
        o.start(start); o.stop(start + 0.4);
      });
    } else if (soundType === 'ding') {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g); g.connect(master);
      o.frequency.value = 1320;
      o.type = 'sine';
      g.gain.setValueAtTime(0.4, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
      o.start(now); o.stop(now + 1.0);
    } else if (soundType === 'alert') {
      [880, 660, 880].forEach((freq, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.connect(g); g.connect(master);
        o.frequency.value = freq;
        o.type = 'square';
        const start = now + i * 0.2;
        g.gain.setValueAtTime(0.25, start);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
        o.start(start); o.stop(start + 0.18);
      });
    } else {
      // Default beep — double beep for better attention
      [0, 0.15].forEach((offset) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.connect(g); g.connect(master);
        o.frequency.value = 880;
        o.type = 'sine';
        const start = now + offset;
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(0.3, start + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
        o.start(start); o.stop(start + 0.5);
      });
    }
  } catch { /* ignore */ }
}


// ---- Wachtrij ----

/**
 * Hoeveel PENDING bestellingen staan er vóór deze bestelling in de wachtrij?
 * Telt alle bestellingen (niet alleen die van de huidige ober) die eerder zijn geplaatst.
 * Werkt ook als de nieuwe bestelling zelf nog niet in de lijst zit.
 */
export function queueAhead(
  orders: { id: string; status: string; created_at: string }[],
  order: { id: string; created_at: string },
): number {
  const t = new Date(order.created_at).getTime();
  return orders.filter((o) =>
    o.status === 'pending' && o.id !== order.id && new Date(o.created_at).getTime() < t,
  ).length;
}

// ---- Keuken: taken verdelen ----

function itemWeight(it: OrderItem): number {
  // Een box telt zwaarder: alle onderdelen moeten klaargemaakt worden.
  if (it.is_box && it.box_items?.length) {
    return Math.max(1, it.box_items.reduce((s, b) => s + b.qty, 0)) * it.qty;
  }
  return Math.max(1, it.qty);
}

/**
 * Bepaalt wie welke regel van een bestelling maakt. Geeft { [itemIndex]: werkerNaam } terug
 * met enkel de regels die gewijzigd moeten worden.
 *
 * - Verdeelt op werklast (aantal stuks), niet blind round-robin. De huidige last van elke
 *   werker in de andere openstaande bestellingen telt mee, zodat niet steeds dezelfde persoon
 *   de eerste (of zwaarste) regel krijgt.
 * - Regels die al aan een werker toegewezen zijn die nog werkt blijven staan (handmatige keuzes
 *   worden niet overschreven), tenzij `force` = true (knop "Taken handmatig verdelen").
 * - Regels die aan iemand toegewezen zijn die niet (meer) werkt worden opnieuw verdeeld.
 */
export function computeAssignments(
  order: Order,
  workerNames: string[],
  otherPending: Order[],
  force = false,
): Record<number, string> {
  const result: Record<number, string> = {};
  if (workerNames.length === 0) return result;

  const load: Record<string, number> = {};
  workerNames.forEach((n) => { load[n] = 0; });
  for (const o of otherPending) {
    for (const it of o.items) {
      if (it.assigned_to && it.assigned_to in load) load[it.assigned_to] += itemWeight(it);
    }
  }

  const todo: number[] = [];
  order.items.forEach((it, i) => {
    const keep = !force && it.assigned_to && workerNames.includes(it.assigned_to);
    if (keep) load[it.assigned_to as string] += itemWeight(it);
    else todo.push(i);
  });

  // Zwaarste regels eerst, dan komt het eerlijkst uit
  todo.sort((a, b) => itemWeight(order.items[b]) - itemWeight(order.items[a]) || a - b);

  for (const i of todo) {
    let best = workerNames[0];
    for (const n of workerNames) if (load[n] < load[best]) best = n;
    result[i] = best;
    load[best] += itemWeight(order.items[i]);
  }
  return result;
}


// ---- Stations (drank / eten) ----

export function stationLabel(s?: Station | null): string {
  return s === 'food' ? 'Eten' : 'Drank';
}

/** Bouw een bestelregel (1 stuk) uit een product, inclusief inkoopprijs, station en bereidingstijd. */
export function itemFromProduct(p: Product): OrderItem {
  return {
    product_id: p.id,
    name: p.name,
    price: Number(p.price),
    emoji: p.emoji,
    qty: 1,
    vakjes_override: p.vakjes_override ?? undefined,
    cost: p.cost_price != null ? Number(p.cost_price) : undefined,
    station: p.station ?? 'drink',
    prep_seconds: p.prep_seconds ?? undefined,
  };
}

/**
 * Splits de regels van één bestelling per keuken. Een box met onderdelen voor beide keukens
 * blijft (met prijs) bij de keuken met de meeste onderdelen; de andere keuken krijgt een
 * kopie zonder prijs (info_only) zodat die ook ziet wat er uit de box moet komen.
 */
/**
 * Klapt boxen uit tot losse producten, zodat de keuken elk onderdeel apart ziet (en per onderdeel
 * een timer kan starten). De box-korting zit verdeeld in de prijs van de onderdelen, zodat het
 * totaal exact gelijk blijft aan de boxprijs. Vakjes worden ook verdeeld zodat het totaal klopt.
 * Boxen zonder volledige onderdeel-gegevens (oude bestellingen) blijven één regel.
 */
export function expandBoxItems(items: OrderItem[], vakjeValue?: number | null): OrderItem[] {
  const out: OrderItem[] = [];
  for (const it of items) {
    const parts = it.box_items;
    const expandable = it.is_box && parts && parts.length > 0 && parts.every((b) => b.product_id && b.price != null);
    if (!expandable || !parts) { out.push(it); continue; }

    const q = it.qty;
    const lines = parts.map((b) => {
      const qty = b.qty * q;
      return { b, qty, regular: Number(b.price) * qty };
    });
    const sumRegular = lines.reduce((s, l) => s + l.regular, 0);
    const sumQty = lines.reduce((s, l) => s + l.qty, 0);
    const total = it.price * q;
    const r2 = (n: number) => Math.round(n * 100) / 100;

    // Verdeel het boxtotaal over de onderdelen (laatste krijgt de afrondingsrest)
    let used = 0;
    const shares = lines.map((l, i) => {
      if (i === lines.length - 1) return Math.max(0, r2(total - used));
      const raw = sumRegular > 0 ? (total * l.regular) / sumRegular : (total * l.qty) / sumQty;
      const v = r2(raw);
      used += v;
      return v;
    });

    // Verdeel de vakjes van de box (grootste rest eerst) zodat het totaal exact klopt
    let vakjesPerLine: number[] | null = null;
    if (vakjeValue != null && vakjeValue > 0) {
      const boxVakjes = vakjesFor(it.price, vakjeValue) * q;
      const weights = shares.map((sh) => (total > 0 ? sh / total : lines[0] ? 1 / lines.length : 0));
      const raws = weights.map((w) => boxVakjes * w);
      const floors = raws.map((r) => Math.floor(r));
      let left = boxVakjes - floors.reduce((a, b) => a + b, 0);
      const order = raws.map((r, i) => ({ i, rest: r - Math.floor(r) })).sort((a, b) => b.rest - a.rest);
      for (const o of order) { if (left <= 0) break; floors[o.i] += 1; left -= 1; }
      vakjesPerLine = floors;
    }

    lines.forEach((l, i) => {
      out.push({
        product_id: l.b.product_id as string,
        name: l.b.name,
        price: l.qty > 0 ? shares[i] / l.qty : 0,
        emoji: l.b.emoji,
        qty: l.qty,
        vakjes_override: vakjesPerLine && l.qty > 0 ? vakjesPerLine[i] / l.qty : undefined,
        cost: l.b.cost ?? undefined,
        station: l.b.station ?? 'drink',
        prep_seconds: l.b.prep_seconds ?? undefined,
        from_box: it.name,
        from_box_qty: q,
        from_box_emoji: it.emoji,
      });
    });
  }
  return out;
}

/** Voegt uitgeklapte box-onderdelen weer samen tot één boxregel (voor bon en overzichten). */
export function collapseBoxItems(items: OrderItem[]): OrderItem[] {
  const out: OrderItem[] = [];
  const boxes = new Map<string, OrderItem>();
  for (const it of items) {
    if (!it.from_box) { out.push(it); continue; }
    const key = it.from_box;
    const boxQty = it.from_box_qty || 1;
    let box = boxes.get(key);
    if (!box) {
      box = { product_id: `box:${key}`, name: key, price: 0, emoji: it.from_box_emoji || '📦', qty: boxQty, is_box: true, box_items: [] };
      boxes.set(key, box);
      out.push(box);
    }
    box.price += (it.price * it.qty) / boxQty;
    box.box_items = [...(box.box_items || []), { name: it.name, qty: it.qty / boxQty, emoji: it.emoji, station: it.station }];
  }
  return out;
}

export function splitItems(items: OrderItem[]): { station: Station; items: OrderItem[] }[] {
  const buckets: Record<Station, OrderItem[]> = { drink: [], food: [] };
  for (const it of items) {
    const primary: Station = it.station ?? 'drink';
    buckets[primary].push(it);
    if (it.is_box && it.box_items?.length) {
      const other: Station = primary === 'drink' ? 'food' : 'drink';
      if (it.box_items.some((b) => (b.station ?? 'drink') === other)) {
        buckets[other].push({ ...it, price: 0, cost: 0, vakjes_override: 0, info_only: true });
      }
    }
  }
  const out: { station: Station; items: OrderItem[] }[] = [];
  if (buckets.drink.length) out.push({ station: 'drink', items: buckets.drink });
  if (buckets.food.length) out.push({ station: 'food', items: buckets.food });
  return out;
}

// ---- Bestelling = groep van delen (drank + eten) ----

export function groupKey(o: { id: string; group_id?: string | null }): string {
  return o.group_id || o.id;
}

export interface OrderGroup {
  key: string;
  num: number;
  table_name: string;
  waiter: string;
  created_at: string;
  rows: Order[]; // drank eerst, dan eten
}

export function groupOrders(orders: Order[]): OrderGroup[] {
  const map = new Map<string, Order[]>();
  for (const o of orders) {
    const k = groupKey(o);
    const arr = map.get(k);
    if (arr) arr.push(o); else map.set(k, [o]);
  }
  return [...map.entries()].map(([key, rows]) => {
    rows.sort((a, b) => (a.station === 'food' ? 1 : 0) - (b.station === 'food' ? 1 : 0));
    const first = rows[0];
    return {
      key,
      num: first.num,
      table_name: first.table_name,
      waiter: first.waiter,
      created_at: rows.reduce((m, r) => (r.created_at < m ? r.created_at : m), first.created_at),
      rows,
    };
  });
}

export type GroupBucket = 'open' | 'completed' | 'cancelled';

/** In welke sectie hoort de hele bestelling: open zolang één deel nog pending is. */
export function groupBucket(g: OrderGroup): GroupBucket {
  const live = g.rows.filter((r) => r.status !== 'cancelled');
  if (live.length === 0) return 'cancelled';
  if (live.some((r) => r.status === 'pending')) return 'open';
  return 'completed';
}

/** Eén samengevoegde bestelling (voor bon en overzicht): items, totaal en vakjes van alle delen. */
export function mergeGroupRows(rows: Order[]): Order {
  const live = rows.filter((r) => r.status !== 'cancelled');
  const base = live.length ? live : rows;
  const first = base[0];
  return {
    ...first,
    items: collapseBoxItems(base.flatMap((r) => r.items.filter((i) => !i.info_only))),
    total: base.reduce((s, r) => s + Number(r.total), 0),
    vakjes: base.reduce((s, r) => s + r.vakjes, 0),
  };
}

// ---- Inkoopprijs ----

export type CostMap = Map<string, number | null | undefined>;

export function costMapFromProducts(products: Product[]): CostMap {
  return new Map(products.map((p) => [p.id, p.cost_price]));
}

/** Inkoopprijs per stuk: bewaard bij de bestelling, anders de huidige inkoopprijs van het product. */
export function itemUnitCost(it: OrderItem, map?: CostMap): number {
  if (it.info_only) return 0;
  if (it.cost != null) return Number(it.cost);
  const c = map?.get(it.product_id);
  return c != null ? Number(c) : 0;
}

export function orderCost(o: { items: OrderItem[] }, map?: CostMap): number {
  return o.items.reduce((s, it) => s + itemUnitCost(it, map) * it.qty, 0);
}

// ---- Timers ----

export function fmtCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Seconden tot de timer afloopt (negatief = al afgelopen); null als er geen actieve timer is. */
export function timerRemaining(it: OrderItem, nowMs: number): number | null {
  if (!it.timer_ends_at || it.timer_done) return null;
  return (new Date(it.timer_ends_at).getTime() - nowMs) / 1000;
}

/** Werkt dit personeelslid momenteel in deze keuken? */
export function worksIn(w: { is_working: boolean; is_working_food?: boolean }, station: Station): boolean {
  return station === 'food' ? !!w.is_working_food : !!w.is_working;
}
