import { useMemo, useRef, useState } from 'react';
import type { Order, Product } from '../lib/types';
import { fmtEUR, groupOrders, groupBucket, groupKey, costMapFromProducts, itemUnitCost, orderCost, collapseBoxItems, type CostMap } from '../lib/utils';
import { Download, FileText, FileSpreadsheet, Printer } from 'lucide-react';

// Alles wat gekocht is telt mee (drank en eten), ook als de keuken het nog niet klaar gezet heeft. Geannuleerd telt niet.
const SOLD = (o: Order) => o.status !== 'cancelled';
const FINISHED = (o: Order) => o.status === 'completed';

export function Stats({ orders, products = [] }: { orders: Order[]; products?: Product[] }) {
  const graphScrollRef = useRef<HTMLDivElement>(null);
  const costMap = useMemo(() => costMapFromProducts(products), [products]);

  // Per hoeveel minuten één balkje in de grafiek staat (wordt onthouden op dit toestel)
  const [bucketMin, setBucketMinState] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('klj_stats_bucket_min'));
      return BUCKET_OPTIONS.includes(v) ? v : 5;
    } catch { return 5; }
  });
  function setBucketMin(v: number) {
    setBucketMinState(v);
    try { localStorage.setItem('klj_stats_bucket_min', String(v)); } catch { /* ignore */ }
  }
  const bucketMs = bucketMin * 60 * 1000;
  const barW = bucketMin <= 1 ? 10 : bucketMin <= 2 ? 12 : BAR_W;

  const s = useMemo(() => {
    // Een bestelling kan uit twee delen bestaan (drank + eten): tellen gebeurt per bestelling.
    const groups = groupOrders(orders);
    const buckets = groups.map(groupBucket);
    const open = buckets.filter((x) => x === 'open').length;
    const completed = buckets.filter((x) => x === 'completed').length;
    const cancelled = buckets.filter((x) => x === 'cancelled').length;
    const active = groups.length - cancelled;

    // Omzet = alles wat besteld en niet geannuleerd is (drank en eten samen)
    const revenueOrders = orders.filter(SOLD);
    const revenue = revenueOrders.reduce((sum, o) => sum + Number(o.total), 0);
    const cost = revenueOrders.reduce((sum, o) => sum + orderCost(o, costMap), 0);
    const profit = revenue - cost;
    const margin = revenue > 0 ? profit / revenue : 0;
    const vakjes = revenueOrders.reduce((sum, o) => sum + o.vakjes, 0);
    const soldGroups = new Set(revenueOrders.map(groupKey)).size;
    const avg = soldGroups ? revenue / soldGroups : 0;

    const waitTimes = groups
      .filter((g) => {
        const live = g.rows.filter(SOLD);
        return live.length > 0 && live.every(FINISHED);
      })
      .map((g) => {
        const live = g.rows.filter(SOLD);
        const endMs = Math.max(...live.map((o) => new Date(o.picked_up_at || o.completed_at || o.updated_at).getTime()));
        return Math.max(0, (endMs - new Date(g.created_at).getTime()) / 60000);
      });
    const avgWait = waitTimes.length ? waitTimes.reduce((a, b) => a + b, 0) / waitTimes.length : 0;

    // Per product (op id, zodat gelijknamige producten niet samenvallen): aantal, omzet, inkoop
    const productCount: Record<string, number> = {};
    const productRevenue: Record<string, number> = {};
    const productCost: Record<string, number> = {};
    const productStation: Record<string, string> = {};
    const productName: Record<string, string> = {};
    revenueOrders.forEach((o) => o.items.forEach((it) => {
      if (it.info_only) return;
      const key = it.product_id || it.name;
      productName[key] = it.name;
      productStation[key] = it.station ?? o.station ?? 'drink';
      productCount[key] = (productCount[key] || 0) + it.qty;
      productRevenue[key] = (productRevenue[key] || 0) + Number(it.price) * it.qty;
      productCost[key] = (productCost[key] || 0) + itemUnitCost(it, costMap) * it.qty;
    }));
    const allProducts = Object.entries(productCount).sort((a, b) => b[1] - a[1]);
    const topProducts: [string, number][] = allProducts.slice(0, 5).map(([key, count]) => [productName[key] ?? key, count]);
    const profitByProduct = allProducts
      .map(([key]) => [productName[key] ?? key, (productRevenue[key] || 0) - (productCost[key] || 0)] as [string, number])
      .sort((a, b) => b[1] - a[1]);

    const tableCount: Record<string, number> = {};
    revenueOrders.forEach((o) => { tableCount[o.table_name] = (tableCount[o.table_name] || 0) + Number(o.total); });
    const topTables = Object.entries(tableCount).sort((a, b) => b[1] - a[1]).slice(0, 5);

    const waiterCount: Record<string, number> = {};
    revenueOrders.forEach((o) => { waiterCount[o.waiter] = (waiterCount[o.waiter] || 0) + Number(o.total); });
    const topWaiters = Object.entries(waiterCount).sort((a, b) => b[1] - a[1]).slice(0, 5);

    // Omzet en winst per gekozen tijdsblok, op de echte (afgeronde) tijdstempel zodat balken en tijd-as kloppen.
    const fiveMin: Record<number, { rev: number; profit: number }> = {};
    revenueOrders.forEach((o) => {
      const key = floorToBucket(new Date(o.created_at).getTime(), bucketMs);
      const cur = fiveMin[key] || { rev: 0, profit: 0 };
      cur.rev += Number(o.total);
      cur.profit += Number(o.total) - orderCost(o, costMap);
      fiveMin[key] = cur;
    });
    const fiveMinRows = buildBuckets(fiveMin, bucketMs);

    const costKnown = cost > 0 || products.some((p) => p.cost_price != null);
    const byStation = stationTotals(orders, costMap);

    return {
      totalActive: active,
      open, completed, cancelled,
      revenue, cost, profit, margin, costKnown, byStation,
      vakjes, avg, avgWait,
      topProducts, topTables, topWaiters,
      hourlyRows: fiveMinRows,
      maxHour: Math.max(1, ...fiveMinRows.map((r) => r[1].rev)),
      allProducts, productName, productRevenue, productCost, productStation, profitByProduct,
      maxProfit: Math.max(1, ...profitByProduct.map((r) => Math.abs(r[1]))),
    };
  }, [orders, costMap, bucketMs, products]);

  const cards = [
    { label: 'Open', value: s.open, color: 'text-seeker-dark' },
    { label: 'Afgerond', value: s.completed, color: 'text-ink' },
    { label: 'Geannuleerd', value: s.cancelled, color: 'text-danger-dark' },
    { label: 'Omzet', value: fmtEUR(s.revenue), color: 'text-seeker-dark' },
    { label: 'Inkoop', value: s.costKnown ? fmtEUR(s.cost) : '—', color: 'text-flag-dark' },
    { label: 'Winst', value: s.costKnown ? fmtEUR(s.profit) : '—', color: s.profit >= 0 ? 'text-seeker-dark' : 'text-danger-dark' },
    { label: 'Marge', value: s.costKnown ? `${Math.round(s.margin * 100)}%` : '—', color: 'text-hider-dark' },
    { label: 'Vakjes', value: s.vakjes, color: 'text-violet-dark' },
    { label: 'Gem. bestelling', value: fmtEUR(s.avg), color: 'text-ink' },
    { label: 'Gem. wachttijd', value: `${Math.round(s.avgWait)}m`, color: 'text-flag-dark' },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-base font-bold text-ink">Statistieken</h2>
        <div className="flex gap-1.5 flex-wrap">
          <button onClick={() => printAllProducts(orders, costMap)} className="btn-primary px-2.5 py-1.5 text-xs flex items-center gap-1.5">
            <Printer size={14} /> Print alles
          </button>
          <button onClick={() => exportCSV(orders, costMap)} className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1.5"><Download size={14} /> CSV</button>
          <button onClick={() => exportExcel(orders, costMap)} className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1.5"><FileSpreadsheet size={14} /> Excel</button>
          <button onClick={() => exportPDF(orders, costMap)} className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1.5"><FileText size={14} /> PDF</button>
        </div>
      </div>

      {!s.costKnown && s.revenue > 0 && (
        <p className="text-ink text-xs card p-2.5">Vul bij Producten de inkoopprijs in om hier ook inkoop, winst en marge te zien.</p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {cards.map((c) => (
          <div key={c.label} className="card p-3">
            <p className="text-ink text-[10px] uppercase tracking-wider">{c.label}</p>
            <p className={`text-xl font-bold ${c.color}`}>{c.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {(['drink', 'food'] as const).map((st) => (
          <div key={st} className="card p-3">
            <p className="text-ink text-[10px] uppercase tracking-wider">{st === 'food' ? '🍟 Eten' : '🥤 Drank'}</p>
            <p className="text-lg font-bold text-seeker-dark">{fmtEUR(s.byStation[st].rev)}</p>
            {s.costKnown && <p className="text-xs text-hider-dark">winst {fmtEUR(s.byStation[st].rev - s.byStation[st].cost)}</p>}
          </div>
        ))}
      </div>

      <div className="card p-3">
        <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
          <p className="section-title">Omzet{s.costKnown ? ' en winst' : ''} per {bucketMin} {bucketMin === 1 ? 'minuut' : 'minuten'}</p>
          <div className="flex items-center gap-1" role="group" aria-label="Minuten per balkje">
            {BUCKET_OPTIONS.map((m) => (
              <button
                key={m}
                onClick={() => setBucketMin(m)}
                className={`px-2 py-1 rounded text-[11px] font-semibold transition ${bucketMin === m ? 'bg-emerald-600 text-ink' : 'bg-wash text-ink hover:text-ink'}`}
              >
                {m}m
              </button>
            ))}
          </div>
          <span className="flex items-center gap-3 text-[10px] text-ink">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-emerald-600/80" /> Omzet</span>
            {s.costKnown && <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-sky-500/80" /> Winst</span>}
            <span>live</span>
          </span>
        </div>
        {s.hourlyRows.length === 0 && <p className="text-ink text-xs">Nog geen data</p>}
        {s.hourlyRows.length > 0 && (
          <div ref={graphScrollRef} className="overflow-x-auto pb-1">
            {/* Eén grid voor balken én labels: elke kolom is exact BAR_W breed, geen tussenruimte. */}
            <div
              className="grid"
              style={{
                gridTemplateColumns: `repeat(${s.hourlyRows.length}, ${barW}px)`,
                gridTemplateRows: '8rem auto',
                width: `${s.hourlyRows.length * barW}px`,
              }}
            >
              {s.hourlyRows.map(([ts, v]) => (
                <div key={`b${ts}`} className="flex items-end justify-center gap-px px-px">
                  {v.rev > 0 && (
                    <div
                      className="flex-1 bg-emerald-600/70 rounded-t hover:bg-emerald-500 transition-colors"
                      style={{ height: `${Math.max(4, (v.rev / s.maxHour) * 100)}%` }}
                      title={`${fmtTime(ts)} – ${fmtTime(ts + bucketMs)} · omzet ${fmtEUR(v.rev)}${s.costKnown ? ` · winst ${fmtEUR(v.profit)}` : ''}`}
                    />
                  )}
                  {s.costKnown && v.rev > 0 && (
                    <div
                      className="flex-1 bg-sky-500/70 rounded-t hover:bg-sky-400 transition-colors"
                      style={{ height: `${Math.max(2, (Math.max(0, v.profit) / s.maxHour) * 100)}%` }}
                      title={`${fmtTime(ts)} – ${fmtTime(ts + bucketMs)} · winst ${fmtEUR(v.profit)}`}
                    />
                  )}
                </div>
              ))}
              {s.hourlyRows.map(([ts]) => {
                const d = new Date(ts);
                const isLabel = (d.getHours() * 60 + d.getMinutes()) % labelEveryMin(bucketMin) === 0;
                return (
                  <div key={`l${ts}`} className="relative h-4 border-t border-wash">
                    {isLabel && (
                      <>
                        <span className="absolute left-0 top-0 h-1.5 border-l border-wash" />
                        <span className="absolute left-0 top-1.5 -translate-x-1/2 text-ink text-[9px] whitespace-nowrap">
                          {fmtTime(ts)}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="grid sm:grid-cols-3 gap-2">
        <TopList title="Top producten" rows={s.topProducts} fmt={(v) => `${v}×`} />
        <TopList title="Top tafels" rows={s.topTables} fmt={(v) => fmtEUR(v)} />
        <TopList title="Top obers" rows={s.topWaiters} fmt={(v) => fmtEUR(v)} />
      </div>

      {s.costKnown && (
        <div className="card p-3">
          <p className="section-title mb-2">Winst per product</p>
          <div className="flex flex-col gap-1.5">
            {s.profitByProduct.map(([name, v]) => (
              <div key={name} className="flex items-center gap-2 text-xs">
                <span className="w-32 sm:w-44 truncate text-ink">{name}</span>
                <div className="flex-1 h-3 bg-wash rounded overflow-hidden">
                  <div
                    className={`h-full rounded ${v >= 0 ? 'bg-sky-500/70' : 'bg-red-500/70'}`}
                    style={{ width: `${Math.max(2, (Math.abs(v) / s.maxProfit) * 100)}%` }}
                  />
                </div>
                <span className={`w-20 text-right font-mono ${v >= 0 ? 'text-hider-dark' : 'text-danger-dark'}`}>{fmtEUR(v)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card p-3">
        <p className="section-title mb-2">Verkocht per product — aantal, omzet{s.costKnown ? ', inkoop en winst' : ''}</p>
        {s.allProducts.length === 0 && <p className="text-ink text-xs">Nog geen data</p>}
        <div className="flex flex-col gap-0.5">
          {s.allProducts.map(([key, v], i) => {
            const rev = s.productRevenue[key] || 0;
            const cst = s.productCost[key] || 0;
            const name = s.productName[key] ?? key;
            return (
              <div key={key} className="flex items-center justify-between text-sm py-1 border-b border-wash last:border-0 gap-2">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="text-ink w-6 text-xs">{i + 1}.</span>
                  <span className="text-ink truncate">{s.productStation[key] === 'food' ? '🍟 ' : '🥤 '}{name}</span>
                </span>
                <span className="text-ink text-xs text-right whitespace-nowrap">
                  <b className="text-ink">{v}</b>× · {fmtEUR(rev)}
                  {s.costKnown && <> · <span className="text-flag-dark">{fmtEUR(cst)}</span> · <span className={rev - cst >= 0 ? 'text-hider-dark' : 'text-danger-dark'}>{fmtEUR(rev - cst)}</span></>}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function TopList({ title, rows, fmt }: { title: string; rows: [string, number][]; fmt: (v: number) => string }) {
  return (
    <div className="card p-3">
      <p className="section-title mb-2">{title}</p>
      {rows.length === 0 && <p className="text-ink text-xs">Nog geen data</p>}
      <div className="flex flex-col gap-0.5">
        {rows.map(([k, v], i) => (
          <div key={k} className="flex items-center justify-between text-sm py-1">
            <span className="flex items-center gap-2">
              <span className="text-ink w-4 text-xs">{i + 1}.</span>
              <span className="text-ink truncate">{k}</span>
            </span>
            <span className="text-ink text-xs">{fmt(v)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const BUCKET_OPTIONS = [1, 2, 5, 10, 15, 30];
const BAR_W = 16; // px per kolom (bij 5 minuten of meer)

function floorToBucket(ms: number, bucketMs: number): number {
  return Math.floor(ms / bucketMs) * bucketMs;
}

// Om de hoeveel minuten er een tijdlabel onder de grafiek komt, afhankelijk van de balkgrootte
function labelEveryMin(bucketMin: number): number {
  if (bucketMin <= 2) return 10;
  if (bucketMin <= 5) return 30;
  if (bucketMin <= 15) return 60;
  return 120;
}

function fmtTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// Bouw een continue reeks tijdsblokken van de eerste bestelling tot nu,
// maar begrensd op max 500 kolommen zodat een lange sessie op 1m de browser niet vastloopt.
function buildBuckets(data: Record<number, { rev: number; profit: number }>, bucketMs: number): [number, { rev: number; profit: number }][] {
  const keys = Object.keys(data).map(Number);
  if (keys.length === 0) return [];
  const end = Math.max(...keys, floorToBucket(Date.now(), bucketMs));
  const minStart = end - 500 * bucketMs;
  const start = Math.max(Math.min(...keys), minStart);
  const buckets: [number, { rev: number; profit: number }][] = [];
  for (let t = start; t <= end; t += bucketMs) buckets.push([t, data[t] || { rev: 0, profit: 0 }]);
  return buckets;
}

// ---- Overzichten en exports (per bestelling, met inkoop en winst, drank én eten) ----

const dec = (n: number) => n.toFixed(2).replace('.', ',');
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const stLabel = (st: string) => (st === 'food' ? 'Eten' : 'Drank');

interface ProductRow { name: string; station: string; qty: number; revenue: number; cost: number; profit: number }

// Totalen per product (en per keuken) uit afgeronde + klare delen
function productTotals(orders: Order[], costMap: CostMap): ProductRow[] {
  const map = new Map<string, ProductRow>();
  orders.filter(SOLD).forEach((o) => o.items.forEach((it) => {
    if (it.info_only) return;
    const station = it.station ?? o.station ?? 'drink';
    const key = `${station}|${it.name}`;
    const row = map.get(key) ?? { name: it.name, station, qty: 0, revenue: 0, cost: 0, profit: 0 };
    row.qty += it.qty;
    row.revenue += Number(it.price) * it.qty;
    row.cost += itemUnitCost(it, costMap) * it.qty;
    row.profit = row.revenue - row.cost;
    map.set(key, row);
  }));
  // Eerst drank, dan eten; binnen elke keuken op aantal
  return [...map.values()].sort((a, b) => (a.station === b.station ? b.qty - a.qty : a.station === 'food' ? 1 : -1));
}

function stationTotals(orders: Order[], costMap: CostMap) {
  const t = { drink: { rev: 0, cost: 0 }, food: { rev: 0, cost: 0 } };
  orders.filter(SOLD).forEach((o) => {
    const st = o.station === 'food' ? 'food' : 'drink';
    t[st].rev += Number(o.total);
    t[st].cost += orderCost(o, costMap);
  });
  return t;
}

interface OrderRow {
  num: number; table: string; waiter: string; status: string;
  drinkTotal: number; foodTotal: number; total: number; cost: number; profit: number; vakjes: number;
  drinkItems: string; foodItems: string; created: string;
}

const itemsText = (rows: Order[]) =>
  collapseBoxItems(rows.flatMap((r) => r.items.filter((i) => !i.info_only))).map((i) => `${i.qty}× ${i.name}`).join('; ');

// Eén rij per bestelling: drank en eten samengevoegd, maar in aparte kolommen
function orderRows(orders: Order[], costMap: CostMap): OrderRow[] {
  const sold = orders.filter(SOLD);
  const map = new Map<string, Order[]>();
  sold.forEach((o) => { const k = groupKey(o); map.set(k, [...(map.get(k) || []), o]); });
  return [...map.values()]
    .map((rows) => {
      const first = rows[0];
      const drinkRows = rows.filter((r) => r.station !== 'food');
      const foodRows = rows.filter((r) => r.station === 'food');
      const drinkTotal = drinkRows.reduce((s, r) => s + Number(r.total), 0);
      const foodTotal = foodRows.reduce((s, r) => s + Number(r.total), 0);
      const total = drinkTotal + foodTotal;
      const cost = rows.reduce((s, r) => s + orderCost(r, costMap), 0);
      return {
        num: first.num,
        table: first.table_name,
        waiter: first.waiter,
        status: [...new Set(rows.map((r) => r.status))].join('/'),
        drinkTotal, foodTotal, total, cost,
        profit: total - cost,
        vakjes: rows.reduce((s, r) => s + r.vakjes, 0),
        drinkItems: itemsText(drinkRows),
        foodItems: itemsText(foodRows),
        created: new Date(first.created_at).toLocaleString('nl-BE'),
      };
    })
    .sort((a, b) => a.num - b.num);
}

function totalsOf(rows: OrderRow[]) {
  const total = rows.reduce((s, r) => s + r.total, 0);
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  return { total, cost, profit: total - cost, margin: total > 0 ? (total - cost) / total : 0 };
}

// Print een overzicht van alle verkochte producten: eerst drank, dan eten, elk met subtotaal
function printAllProducts(orders: Order[], costMap: CostMap) {
  const products = productTotals(orders, costMap);
  const totalQty = products.reduce((s, p) => s + p.qty, 0);
  const totalRevenue = products.reduce((s, p) => s + p.revenue, 0);
  const totalCost = products.reduce((s, p) => s + p.cost, 0);
  const showCost = totalCost > 0;

  const w = window.open('', '_blank', 'width=700,height=800');
  if (!w) return;

  const section = (st: 'drink' | 'food') => {
    const list = products.filter((p) => p.station === st);
    if (!list.length) return '';
    const rev = list.reduce((s, p) => s + p.revenue, 0);
    const cst = list.reduce((s, p) => s + p.cost, 0);
    const qty = list.reduce((s, p) => s + p.qty, 0);
    const rows = list.map((p) =>
      `<tr><td>${esc(p.name)}</td><td style="text-align:center">${p.qty}×</td><td style="text-align:right">${fmtEUR(p.revenue)}</td>${showCost ? `<td style="text-align:right">${fmtEUR(p.cost)}</td><td style="text-align:right">${fmtEUR(p.profit)}</td>` : ''}</tr>`
    ).join('');
    return `<h2>${st === 'food' ? '🍟 Eten' : '🥤 Drank'}</h2>
    <table>
      <thead><tr><th>Product</th><th style="text-align:center">Aantal</th><th style="text-align:right">Omzet</th>${showCost ? '<th style="text-align:right">Inkoop</th><th style="text-align:right">Winst</th>' : ''}</tr></thead>
      <tbody>${rows}
      <tr class="sub"><td>Subtotaal ${stLabel(st).toLowerCase()}</td><td style="text-align:center">${qty}×</td><td style="text-align:right">${fmtEUR(rev)}</td>${showCost ? `<td style="text-align:right">${fmtEUR(cst)}</td><td style="text-align:right">${fmtEUR(rev - cst)}</td>` : ''}</tr></tbody>
    </table>`;
  };

  w.document.write(`<!doctype html><html><head><title>KLJ — Productoverzicht</title><style>
    body{font-family:system-ui;padding:24px;color:#111}
    h1{margin:0 0 4px 0;font-size:20px}
    h2{margin:22px 0 6px;font-size:16px}
    .meta{color:#666;font-size:13px;margin-bottom:8px}
    table{width:100%;border-collapse:collapse;font-size:14px}
    th,td{border-bottom:1px solid #ddd;padding:8px 12px;text-align:left}
    th{background:#f5f5f5;font-weight:600;text-transform:uppercase;font-size:11px;letter-spacing:0.5px}
    tr.sub td{font-weight:bold;background:#fafafa;border-top:2px solid #bbb}
    .totals{margin-top:20px;padding-top:12px;border-top:2px solid #333;font-weight:bold;font-size:16px}
    .totals div{display:flex;justify-content:space-between;padding:4px 0}
  </style></head><body>
    <h1>KLJ Bestelsysteem — Productoverzicht</h1>
    <p class="meta">${new Date().toLocaleString('nl-BE')} · ${products.length} producten · ${totalQty} stuks verkocht</p>
    ${section('drink')}${section('food')}
    <div class="totals">
      <div><span>Totaal stuks:</span><span>${totalQty}×</span></div>
      <div><span>Totale omzet:</span><span>${fmtEUR(totalRevenue)}</span></div>
      ${showCost ? `<div><span>Totale inkoop:</span><span>${fmtEUR(totalCost)}</span></div><div><span>Totale winst:</span><span>${fmtEUR(totalRevenue - totalCost)}</span></div>` : ''}
    </div>
  </body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

function csvText(orders: Order[], costMap: CostMap): string {
  const rows = orderRows(orders, costMap);
  const q = (t: string) => `"${t.replace(/"/g, '""')}"`;
  const header = ['Nummer', 'Tafel', 'Ober', 'Status', 'Omzet drank', 'Omzet eten', 'Omzet totaal', 'Inkoop', 'Winst', 'Vakjes', 'Drank', 'Eten', 'Tijdstip'];
  const lines = [header.join(';'), ...rows.map((r) => [r.num, q(r.table), q(r.waiter), r.status, dec(r.drinkTotal), dec(r.foodTotal), dec(r.total), dec(r.cost), dec(r.profit), r.vakjes, q(r.drinkItems), q(r.foodItems), q(r.created)].join(';'))];
  const t = totalsOf(rows);
  lines.push('', ['Totaal', '', '', '', dec(rows.reduce((s, r) => s + r.drinkTotal, 0)), dec(rows.reduce((s, r) => s + r.foodTotal, 0)), dec(t.total), dec(t.cost), dec(t.profit), '', '', '', ''].join(';'));
  lines.push('', ['Keuken', 'Product', 'Aantal', 'Omzet', 'Inkoop', 'Winst'].join(';'));
  productTotals(orders, costMap).forEach((p) => lines.push([stLabel(p.station), q(p.name), p.qty, dec(p.revenue), dec(p.cost), dec(p.profit)].join(';')));
  const st = stationTotals(orders, costMap);
  lines.push('', ['Keuken', 'Omzet', 'Inkoop', 'Winst'].join(';'));
  (['drink', 'food'] as const).forEach((k) => lines.push([stLabel(k), dec(st[k].rev), dec(st[k].cost), dec(st[k].rev - st[k].cost)].join(';')));
  return '\uFEFF' + lines.join('\n');
}

function excelHtml(orders: Order[], costMap: CostMap): string {
  const rows = orderRows(orders, costMap);
  const t = totalsOf(rows);
  const header = '<tr><th>Nummer</th><th>Tafel</th><th>Ober</th><th>Status</th><th>Omzet drank</th><th>Omzet eten</th><th>Omzet totaal</th><th>Inkoop</th><th>Winst</th><th>Vakjes</th><th>Drank</th><th>Eten</th><th>Tijdstip</th></tr>';
  const body = rows.map((r) => `<tr><td>${r.num}</td><td>${esc(r.table)}</td><td>${esc(r.waiter)}</td><td>${r.status}</td><td>${dec(r.drinkTotal)}</td><td>${dec(r.foodTotal)}</td><td>${dec(r.total)}</td><td>${dec(r.cost)}</td><td>${dec(r.profit)}</td><td>${r.vakjes}</td><td>${esc(r.drinkItems)}</td><td>${esc(r.foodItems)}</td><td>${r.created}</td></tr>`).join('');
  const totalRow = `<tr><th colspan="4">Totaal</th><th>${dec(rows.reduce((s, r) => s + r.drinkTotal, 0))}</th><th>${dec(rows.reduce((s, r) => s + r.foodTotal, 0))}</th><th>${dec(t.total)}</th><th>${dec(t.cost)}</th><th>${dec(t.profit)}</th><th colspan="4"></th></tr>`;
  const st = stationTotals(orders, costMap);
  const stationTable = `<tr><th>Keuken</th><th>Omzet</th><th>Inkoop</th><th>Winst</th></tr>` + (['drink', 'food'] as const).map((k) => `<tr><td>${stLabel(k)}</td><td>${dec(st[k].rev)}</td><td>${dec(st[k].cost)}</td><td>${dec(st[k].rev - st[k].cost)}</td></tr>`).join('');
  const prodHeader = '<tr><th>Keuken</th><th>Product</th><th>Aantal</th><th>Omzet</th><th>Inkoop</th><th>Winst</th></tr>';
  const prodBody = productTotals(orders, costMap).map((p) => `<tr><td>${stLabel(p.station)}</td><td>${esc(p.name)}</td><td>${p.qty}</td><td>${dec(p.revenue)}</td><td>${dec(p.cost)}</td><td>${dec(p.profit)}</td></tr>`).join('');
  return `<html><head><meta charset="utf-8"></head><body><table border="1">${header}${body}${totalRow}</table><br><table border="1">${stationTable}</table><br><table border="1">${prodHeader}${prodBody}</table></body></html>`;
}

function exportCSV(orders: Order[], costMap: CostMap) {
  download(new Blob([csvText(orders, costMap)], { type: 'text/csv;charset=utf-8' }), 'csv');
}

function exportExcel(orders: Order[], costMap: CostMap) {
  download(new Blob([excelHtml(orders, costMap)], { type: 'application/vnd.ms-excel' }), 'xls');
}

function exportPDF(orders: Order[], costMap: CostMap) {
  const rows = orderRows(orders, costMap);
  const t = totalsOf(rows);
  const prods = productTotals(orders, costMap);
  const st = stationTotals(orders, costMap);
  const w = window.open('', '_blank', 'width=1000,height=700');
  if (!w) return;
  const body = rows.map((r) => `<tr><td>${r.num}</td><td>${esc(r.table)}</td><td>${esc(r.waiter)}</td><td>${fmtEUR(r.drinkTotal)}</td><td>${fmtEUR(r.foodTotal)}</td><td>${fmtEUR(r.total)}</td><td>${fmtEUR(r.cost)}</td><td>${fmtEUR(r.profit)}</td><td>${r.vakjes}</td><td>${esc(r.drinkItems)}</td><td>${esc(r.foodItems)}</td><td>${r.created}</td></tr>`).join('');
  const prodBody = prods.map((p) => `<tr><td>${stLabel(p.station)}</td><td>${esc(p.name)}</td><td>${p.qty}×</td><td>${fmtEUR(p.revenue)}</td><td>${fmtEUR(p.cost)}</td><td>${fmtEUR(p.profit)}</td></tr>`).join('');
  const stBody = (['drink', 'food'] as const).map((k) => `<tr><td>${stLabel(k)}</td><td>${fmtEUR(st[k].rev)}</td><td>${fmtEUR(st[k].cost)}</td><td>${fmtEUR(st[k].rev - st[k].cost)}</td></tr>`).join('');
  w.document.write(`<!doctype html><html><head><title>KLJ Statistieken</title><style>body{font-family:system-ui;padding:24px}h1{margin-bottom:8px}h2{margin:24px 0 8px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ccc;padding:4px 8px;text-align:left}th{background:#f0f0f0}.cards{display:flex;gap:12px;margin:12px 0}.c{border:1px solid #ccc;border-radius:6px;padding:8px 14px}.c b{display:block;font-size:18px}</style></head><body><h1>KLJ Bestelsysteem — Statistieken</h1><p>${rows.length} bestellingen · ${new Date().toLocaleString('nl-BE')}</p><div class="cards"><div class="c">Omzet<b>${fmtEUR(t.total)}</b></div><div class="c">Inkoop<b>${fmtEUR(t.cost)}</b></div><div class="c">Winst<b>${fmtEUR(t.profit)}</b></div><div class="c">Marge<b>${Math.round(t.margin * 100)}%</b></div></div><h2>Per keuken</h2><table><thead><tr><th>Keuken</th><th>Omzet</th><th>Inkoop</th><th>Winst</th></tr></thead><tbody>${stBody}</tbody></table><h2>Per product</h2><table><thead><tr><th>Keuken</th><th>Product</th><th>Aantal</th><th>Omzet</th><th>Inkoop</th><th>Winst</th></tr></thead><tbody>${prodBody}</tbody></table><h2>Per bestelling</h2><table><thead><tr><th>#</th><th>Tafel</th><th>Ober</th><th>Omzet drank</th><th>Omzet eten</th><th>Totaal</th><th>Inkoop</th><th>Winst</th><th>Vakjes</th><th>Drank</th><th>Eten</th><th>Tijdstip</th></tr></thead><tbody>${body}</tbody></table></body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

/**
 * Back-up bij het afsluiten van het evenement: CSV en Excel met alle bestellingen,
 * omzet, inkoop en winst worden direct gedownload.
 */
export function downloadBackup(orders: Order[], products: Product[], eventName: string) {
  const costMap = costMapFromProducts(products);
  const base = `klj-${eventName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'evenement'}-backup`;
  download(new Blob([csvText(orders, costMap)], { type: 'text/csv;charset=utf-8' }), 'csv', base);
  window.setTimeout(() => download(new Blob([excelHtml(orders, costMap)], { type: 'application/vnd.ms-excel' }), 'xls', base), 400);
}

function download(blob: Blob, ext: string, base = 'klj-statistieken') {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${base}-${new Date().toISOString().slice(0, 10)}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
