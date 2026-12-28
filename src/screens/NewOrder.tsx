import { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Minus, Plus, Send, Loader2, Search, ChevronDown, Package } from 'lucide-react';
import type { Product, OrderItem, Order, Box, Station } from '../lib/types';
import { fmtEUR, vakjesFor, queueAhead, itemFromProduct, uid } from '../lib/utils';
import { OrderConfirmModal } from '../components/OrderConfirmModal';
import { ThemeToggle } from '../components/ThemeControls';

interface Props {
  products: Product[];
  vakjeValue: number;
  waiter: string;
  boxes?: Box[];
  /** Alle bestellingen van de sessie (live), voor de wachtrijpositie in de bevestigingspopup. */
  orders?: Order[];
  closed?: boolean;
  onBack: () => void;
  onSubmit: (table: string, items: OrderItem[], note?: string, clientOrderId?: string) => Promise<Order>;
}

export function NewOrder({ products, vakjeValue, waiter, boxes, orders = [], closed, onBack, onSubmit }: Props) {
  const [table, setTable] = useState('');
  const [cart, setCart] = useState<Record<string, OrderItem>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [confirmData, setConfirmData] = useState<{ items: OrderItem[]; table: string; order: Order } | null>(null);
  const cartBarRef = useRef<HTMLDivElement>(null);
  const submitAttemptRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const [cartBarHeight, setCartBarHeight] = useState(0);

  // Hidden products are excluded entirely; unavailable products show grayed out
  const visible = products.filter((p) => (p.availability || (p.available ? 'available' : 'unavailable')) !== 'hidden');
  const filtered = query.trim()
    ? visible.filter((p) =>
        p.name.toLowerCase().includes(query.trim().toLowerCase()) ||
        p.category.toLowerCase().includes(query.trim().toLowerCase()))
    : visible;
  const categories = [...new Set(filtered.map((p) => p.category))].sort();
  const cartLines = Object.values(cart);
  const total = cartLines.reduce((s, l) => s + l.price * l.qty, 0);
  const vakjes = cartLines.reduce((s, l) => s + vakjesFor(l.price, vakjeValue, l.vakjes_override) * l.qty, 0);

  function add(p: Product) {
    setCart((c) => {
      const ex = c[p.id];
      return { ...c, [p.id]: ex ? { ...ex, qty: ex.qty + 1 } : itemFromProduct(p) };
    });
  }

  function addBox(box: Box) {
    const rawItems = box.box_items || [];
    const boxItems = rawItems.map((bi) => {
      const prod = products.find((p) => p.id === bi.product_id) ?? bi.product;
      return {
        name: prod?.name || 'Onbekend',
        qty: bi.quantity,
        emoji: prod?.emoji || '📦',
        station: (prod?.station ?? 'drink') as Station,
        product_id: bi.product_id,
        price: prod ? Number(prod.price) : undefined,
        cost: prod?.cost_price != null ? Number(prod.cost_price) : undefined,
        prep_seconds: prod?.prep_seconds ?? undefined,
      };
    });
    // De box hoort bij de keuken met de meeste onderdelen (gelijk = drank)
    const foodQty = boxItems.filter((b) => b.station === 'food').reduce((s, b) => s + b.qty, 0);
    const drinkQty = boxItems.filter((b) => b.station !== 'food').reduce((s, b) => s + b.qty, 0);
    const boxStation: Station = foodQty > drinkQty ? 'food' : 'drink';
    const boxCost = rawItems.reduce((s, bi) => {
      const prod = products.find((p) => p.id === bi.product_id) ?? bi.product;
      return s + (prod?.cost_price != null ? Number(prod.cost_price) * bi.quantity : 0);
    }, 0);
    const boxPrice = Math.max(0, rawItems.reduce((s, bi) => {
      const prod = products.find((p) => p.id === bi.product_id) ?? bi.product;
      return s + (prod ? Number(prod.price) * bi.quantity : 0);
    }, 0) - (Number(box.discount) || 0));
    const boxKey = `box-${box.id}`;
    setCart((c) => {
      const ex = c[boxKey];
      if (ex) return { ...c, [boxKey]: { ...ex, qty: ex.qty + 1 } };
      return {
        ...c,
        [boxKey]: {
          product_id: boxKey,
          name: box.name,
          price: boxPrice,
          emoji: '📦',
          qty: 1,
          is_box: true,
          box_items: boxItems,
          station: boxStation,
          cost: boxCost,
        },
      };
    });
  }

  function dec(id: string) {
    setCart((c) => {
      const ex = c[id];
      if (!ex) return c;
      if (ex.qty <= 1) { const rest = { ...c }; delete rest[id]; return rest; }
      return { ...c, [id]: { ...ex, qty: ex.qty - 1 } };
    });
  }
  function setNoteLine(id: string, n: string) {
    setCart((c) => c[id] ? { ...c, [id]: { ...c[id], note: n } } : c);
  }

  function toggleCat(cat: string) {
    setCollapsedCats((s) => ({ ...s, [cat]: !s[cat] }));
  }

  useEffect(() => {
    const el = cartBarRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCartBarHeight(el.offsetHeight));
    ro.observe(el);
    setCartBarHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, [cartLines.length]);

  async function submit() {
    if (!table.trim()) return setErr('Vul een tafelnummer in (alleen cijfers).');
    if (cartLines.length === 0) return setErr('Voeg minstens één product toe.');
    setBusy(true); setErr('');
    const submittedTable = table.trim();
    const submittedNote = note.trim();
    const submittedItems = cartLines.map((item) => ({
      ...item,
      ...(item.box_items ? { box_items: item.box_items.map((boxItem) => ({ ...boxItem })) } : {}),
    }));
    const fingerprint = JSON.stringify({ table: submittedTable, items: submittedItems, note: submittedNote });
    const attempt = submitAttemptRef.current?.fingerprint === fingerprint
      ? submitAttemptRef.current
      : { fingerprint, id: uid() };
    submitAttemptRef.current = attempt;
    try {
      const order = await onSubmit(submittedTable, submittedItems, submittedNote || undefined, attempt.id);
      setConfirmData({ items: submittedItems, table: submittedTable, order });
      setCart((current) => JSON.stringify(Object.values(current)) === JSON.stringify(submittedItems) ? {} : current);
      setNote((current) => current === submittedNote ? '' : current);
      setTable((current) => current === submittedTable ? '' : current);
      if (submitAttemptRef.current?.id === attempt.id) submitAttemptRef.current = null;
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Verzenden mislukt.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="min-h-full flex flex-col waiter-touch">
      <div className="sticky top-0 z-20 bg-paper backdrop-blur border-b border-wash px-3 py-2 flex items-center gap-2">
        <button onClick={onBack} className="btn-ghost p-1.5" aria-label="Terug"><ArrowLeft size={18} /></button>
        <h2 className="text-base font-bold text-ink truncate min-w-0">Nieuwe bestelling</h2>
        <ThemeToggle compact />
        <span className="ml-auto text-xs text-ink truncate min-w-0">Ober: {waiter}</span>
      </div>

      {closed && (
        <div className="bg-red-500/15 border-b border-red-500/30 text-danger-dark text-xs px-3 py-2 text-center">
          Het evenement is afgesloten. Je kunt geen nieuwe bestellingen meer versturen — vraag de host om het te heropenen.
        </div>
      )}

      {/* Table input — numbers only */}
      <div className="p-3 border-b border-wash">
        <label className="label">1. Tafelnummer</label>
        <input
          className="input text-lg max-w-[160px] mt-1 font-mono"
          placeholder="bv. 12"
          inputMode="numeric"
          pattern="[0-9]*"
          value={table}
          onChange={(e) => setTable(e.target.value.replace(/[^0-9]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).blur()}
        />
      </div>

      {/* Products */}
      <div className="px-3 pt-3" style={{ paddingBottom: cartBarHeight + 16 }}>
        <label className="label">2. Producten</label>
        <div className="relative mt-1 mb-3">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink" />
          <input className="input pl-9" placeholder="Product zoeken..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>

        {/* Boxen */}
        {boxes && boxes.length > 0 && !query.trim() && (
          <div className="mb-4">
            <div className="flex items-center gap-1.5 py-1.5 px-2">
              <Package size={14} className="text-flag-dark" />
              <span className="section-title">Boxen</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {boxes.map((box) => {
                const line = cart[`box-${box.id}`];
                const itemNames = (box.box_items || []).map((bi) => bi.product?.name || '?').join(', ');
                const boxUnavailable = (box.box_items || []).some((bi) => {
                  const prod = products.find((p) => p.id === bi.product_id) ?? bi.product;
                  if (!prod) return true;
                  const avail = prod.availability || (prod.available ? 'available' : 'unavailable');
                  return avail !== 'available';
                });
                const boxItemsTotal = (box.box_items || []).reduce((s, bi) => {
                  const prod = products.find((p) => p.id === bi.product_id) ?? bi.product;
                  return s + (prod ? Number(prod.price) * bi.quantity : 0);
                }, 0);
                const boxFinalPrice = Math.max(0, boxItemsTotal - (Number(box.discount) || 0));
                return (
                  <button
                    key={box.id}
                    onClick={() => !boxUnavailable && addBox(box)}
                    disabled={boxUnavailable}
                    className={`card p-2.5 text-left transition relative ${boxUnavailable ? 'opacity-40 cursor-not-allowed' : line ? 'border-amber-500/40 active:scale-[0.97]' : 'hover:border-wash active:scale-[0.97] border-amber-500/20'}`}
                  >
                    <div className="text-2xl mb-1">📦</div>
                    <p className="font-semibold text-sm text-ink leading-tight">{box.name}</p>
                    <p className="text-ink text-[10px] truncate">{itemNames}</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      {Number(box.discount) > 0 && (
                        <span className="text-ink text-[10px] line-through font-mono">{fmtEUR(boxItemsTotal)}</span>
                      )}
                      <span className="text-seeker-dark text-xs font-semibold">{fmtEUR(boxFinalPrice)}</span>
                    </div>
                    {boxUnavailable && <p className="text-flag-dark text-[10px] font-semibold">Niet beschikbaar</p>}
                    {line && (
                      <span className="absolute top-1.5 right-1.5 bg-amber-600 text-ink rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">
                        {line.qty}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {filtered.length === 0 && <p className="text-ink text-sm">Geen producten gevonden.</p>}

        {categories.map((cat) => {
          const isCollapsed = collapsedCats[cat];
          const catProducts = filtered.filter((p) => p.category === cat);
          return (
            <div key={cat} className="mb-3">
              <button
                onClick={() => toggleCat(cat)}
                className="w-full flex items-center gap-2 py-1.5 px-2 hover:bg-wash rounded-md transition"
              >
                <ChevronDown size={14} className={`text-ink transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
                <span className="section-title">{cat}</span>
                <span className="text-ink text-xs">({catProducts.length})</span>
              </button>
              {!isCollapsed && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 mt-1">
                  {catProducts.map((p) => {
                    const avail = p.availability || (p.available ? 'available' : 'unavailable');
                    const isUnavailable = avail === 'unavailable';
                    const line = cart[p.id];
                    return (
                      <button
                        key={p.id}
                        onClick={() => !isUnavailable && add(p)}
                        disabled={isUnavailable}
                        className={`card p-2.5 text-left transition relative ${isUnavailable ? 'opacity-40 cursor-not-allowed' : line ? 'border-emerald-500/40 active:scale-[0.97]' : 'hover:border-wash active:scale-[0.97]'}`}
                      >
                        {p.photo_url ? (
                          <img src={p.photo_url} alt="" className="w-full h-16 rounded object-cover mb-1" onError={(e) => (e.currentTarget.style.display = 'none')} />
                        ) : (
                          <div className="text-2xl mb-1">{p.emoji}</div>
                        )}
                        <p className="font-semibold text-sm text-ink leading-tight">{p.name}</p>
                        <p className="text-seeker-dark text-xs">{fmtEUR(Number(p.price))}</p>
                        <p className="text-ink text-[10px]">{vakjesFor(Number(p.price), vakjeValue, p.vakjes_override)} vakjes</p>
                        {isUnavailable && <p className="text-flag-dark text-[10px] font-semibold">Niet beschikbaar</p>}
                        {line && (
                          <span className="absolute top-1.5 right-1.5 bg-emerald-600 text-ink rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">
                            {line.qty}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Cart bar */}
      {cartLines.length > 0 && (
        <div ref={cartBarRef} className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-wash p-3">
          <div className="max-w-3xl mx-auto">
            <div className="flex flex-col gap-1.5 mb-2 max-h-32 overflow-y-auto">
              {cartLines.map((l) => (
                <div key={l.product_id} className="flex items-center gap-2 text-sm">
                  <span className="bg-wash rounded px-1.5 py-0.5 font-mono text-xs font-bold">{l.qty}×</span>
                  <span className="flex-1 min-w-0 truncate text-ink">{l.name}</span>
                  {l.is_box && l.box_items && (
                    <span className="text-flag-dark text-[10px] hidden sm:inline">({l.box_items.length} items)</span>
                  )}
                  <input
                    className="input py-1 px-2 text-xs flex-none w-28"
                    placeholder="opmerking"
                    value={l.note || ''}
                    onChange={(e) => setNoteLine(l.product_id, e.target.value)}
                  />
                  <button onClick={() => dec(l.product_id)} className="btn-ghost p-1"><Minus size={12} /></button>
                  <button onClick={() => {
                    if (l.is_box) {
                      const box = boxes?.find((b) => `box-${b.id}` === l.product_id);
                      if (box) addBox(box);
                    } else {
                      const prod = products.find((p) => p.id === l.product_id);
                      const avail = prod ? (prod.availability || (prod.available ? 'available' : 'unavailable')) : 'hidden';
                      if (prod && avail === 'available') add(prod);
                    }
                  }} className="btn-ghost p-1"><Plus size={12} /></button>
                </div>
              ))}
            </div>
            <input className="input mb-2 text-sm" placeholder="Algemene opmerking (bv. zonder ijs)" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm">
                <span className="text-ink">Totaal: </span>
                <span className="font-bold text-base text-ink">{fmtEUR(total)}</span>
                <span className="text-violet-dark ml-2 text-xs">{vakjes} vakjes</span>
              </div>
              <button onClick={submit} className="btn-primary px-5 py-2.5 text-sm flex-1 sm:flex-none" disabled={busy || !!closed}>
                {busy ? <Loader2 className="animate-spin" size={16} /> : <><Send size={16} /> Verzenden</>}
              </button>
            </div>
            {err && <p className="text-danger-dark text-xs mt-1.5">{err}</p>}
          </div>
        </div>
      )}

      {/* Confirmation modal — wachtrijpositie wordt live uit `orders` berekend */}
      {confirmData && (() => {
        const sent = confirmData.order;
        const isLocal = String(sent.id).startsWith('local-');
        const siblings = sent.group_id ? orders.filter((o) => o.group_id === sent.group_id) : [];
        const liveRows = siblings.length ? siblings : [orders.find((o) => o.id === sent.id) ?? sent];
        const pendingRows = liveRows.filter((r) => r.status === 'pending');
        const stations = new Set<Station>(
          confirmData.items.flatMap((it) =>
            it.is_box && it.box_items?.length ? it.box_items.map((b) => (b.station ?? 'drink') as Station) : [(it.station ?? 'drink') as Station],
          ),
        );
        const ahead = !isLocal && pendingRows.length > 0
          ? Math.max(...[...stations].map((st) => queueAhead(orders.filter((o) => (o.station ?? 'drink') === st), sent)))
          : null;
        const claimedBy = pendingRows.map((r) => r.kitchen_claimed_by).find(Boolean) ?? null;
        return (
          <OrderConfirmModal
            items={confirmData.items}
            table={confirmData.table}
            orderNum={sent.num || undefined}
            vakjeValue={vakjeValue}
            queueAhead={ahead}
            claimedBy={claimedBy}
            offline={isLocal}
            onClose={() => setConfirmData(null)}
          />
        );
      })()}
    </div>
  );
}
