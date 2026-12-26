import { useLiveSession } from '../lib/useLiveSession';
import { useState, useEffect, useMemo, useRef } from 'react';
import { LogOut, Plus, Search, History, ChartBar as BarChart3, ArrowLeft, MoveVertical as MoreVertical, TriangleAlert as AlertTriangle, User, Flame, Clock } from 'lucide-react';
import type { Session, Product, Order, OrderItem, Box } from '../lib/types';
import { fetchProducts, fetchOrders, createOrder, updateOrderStatus, updateOrder, requestPrint, fetchBoxes } from '../lib/db';
import { OrderCard, type TimerThresholds } from '../components/OrderCard';
import { Stats } from '../components/Stats';
import { EditOrderModal, CancelModal, DetailsModal } from '../components/OrderModals';
import { useToast } from '../components/Toast';
import { ThemeToggle } from '../components/ThemeControls';
import { StatusDot, EmptyState } from '../components/ui';
import { stationLabel, fmtEUR, statusLabel, nextStatus, prevStatus, queueAhead, groupOrders, groupBucket, vakjesFor, type OrderGroup } from '../lib/utils';
import { OrderGroupFrame } from '../components/OrderGroupFrame';
import { AlertControls, AudioBlockedBanner } from '../components/AlertControls';
import { alertSound, alertNotify } from '../lib/alerts';
import { useRealtime } from '../lib/useRealtime';
import { NewOrder } from './NewOrder';
import { OrderConfirmModal } from '../components/OrderConfirmModal';

type View = 'main' | 'new' | 'search' | 'history' | 'stats';
type ConnStatus = 'online' | 'sync' | 'offline';

interface Props {
  session: Session;
  waiterName: string;
  onLeave: () => void;
  connStatus: ConnStatus;
}

export function WaiterDashboard({ session: initialSession, waiterName, onLeave, connStatus }: Props) {
  const [session] = useLiveSession(initialSession);
  const { push } = useToast();
  const timers: TimerThresholds = {
    yellow: session.timer_yellow ?? 5,
    orange: session.timer_orange ?? 8,
    red: session.timer_red ?? 10,
    critical: session.timer_critical ?? 15,
  };
  const [view, setView] = useState<View>('main');
  const [products, setProducts] = useState<Product[]>([]);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [confirmOrder, setConfirmOrder] = useState<Order | null>(null);
  const [editOrder, setEditOrder] = useState<Order | null>(null);
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [detailsOrder, setDetailsOrder] = useState<Order | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [q, setQ] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [skipConfirm, setSkipConfirm] = useState<Order | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const toggleExpanded = (id: string) => setExpandedIds((s) => { const n = new Set(s); if (n.has(id)) { n.delete(id); } else { n.add(id); } return n; });

  async function refresh() {
    try {
      const [ps, os] = await Promise.all([fetchProducts(session.id), fetchOrders(session.id)]);
      setProducts(ps); setOrders(os);
      fetchBoxes(session.id).then(setBoxes).catch(() => {});
    } catch {}
  }
  useEffect(() => { refresh(); /* eslint-disable-next-line */ }, [session.id]);

  useRealtime(session.id, refresh, () => {}, undefined);

  useEffect(() => {
    const onSync = () => { void refresh(); };
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('klj-orders-synced', onSync);
    document.addEventListener('visibilitychange', onVisible);
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 15000);
    return () => {
      window.removeEventListener('klj-orders-synced', onSync);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(t);
    };
    // eslint-disable-next-line
  }, [session.id]);

  const myOrders = useMemo(() => orders.filter((o) => o.waiter === waiterName), [orders, waiterName]);

  // Een bestelling kan uit twee delen bestaan (drank + eten). Ze horen samen in één kader.
  // "Verzonden" = minstens één deel is nog bezig.
  const receivedGroups = useMemo(() =>
    groupOrders(orders)
      .filter((g) => groupBucket(g) === 'open' && (!onlyMine || g.waiter === waiterName))
      .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [orders, onlyMine, waiterName]);
  const completedGroups = useMemo(() =>
    groupOrders(orders)
      .filter((g) => { const bk = groupBucket(g); return (bk === 'completed' || bk === 'done') && (!onlyMine || g.waiter === waiterName); })
      .sort((a, b) => {
        const t = (g: OrderGroup) => g.rows.reduce((m, r) => { const x = r.picked_up_at || r.updated_at; return x > m ? x : m; }, '');
        return t(b).localeCompare(t(a));
      }),
    [orders, onlyMine, waiterName]);

  // Queue position: gebaseerd op ALLE openstaande bestellingen, ook als "Alleen mij" aan staat
  // (anders klopt "x voor jou" niet). 0 = aan de beurt, 1+ = wachtend.
  const queuePositionMap = useMemo(() => {
    const map = new Map<string, number>();
    const all = orders.filter((o) => o.status === 'pending');
    all.forEach((o) => { map.set(o.id, queueAhead(all.filter((x) => (x.station ?? 'drink') === (o.station ?? 'drink')), o)); });
    return map;
  }, [orders]);

  async function submitOrder(table: string, items: OrderItem[], note?: string, clientOrderId?: string): Promise<Order> {
    const o = await createOrder(session.id, table, waiterName, items, session.vakje_value, note, clientOrderId);
    push(`Bestelling #${o.num || '(lokaal)'} verzonden`, 'success');
    refresh();
    return o;
  }

  // Waiter can ALWAYS advance an order — even if kitchen forgot to mark done (noodoplossing).
  // But if the kitchen hasn't finished yet (status pending), show a clear skip-warning first.
  function handleAdvance(o: Order) {
    const next = nextStatus(o.status);
    if (next === null) return;
    if (o.status === 'pending') {
      setSkipConfirm(o);
      return;
    }
    void doAdvance(o);
  }

  // Eigen acties (overslaan, terugzetten...) geven geen "klaar"-melding
  const ownActionIdsRef = useRef<Set<string>>(new Set());
  const markOwnAction = (orderId: string) => {
    ownActionIdsRef.current.add(orderId);
    window.setTimeout(() => ownActionIdsRef.current.delete(orderId), 8000);
  };
  const prevStatusRef = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const prev = prevStatusRef.current;
    if (prev) {
      const ready = orders.filter((o) =>
        o.waiter === waiterName &&
        !ownActionIdsRef.current.has(o.id) &&
        prev.get(o.id) === 'pending' &&
        (o.status === 'completed' || o.status === 'done'),
      );
      if (ready.length > 0) {
        const r = ready[0];
        push(`Bestelling #${r.num} klaar (${stationLabel(r.station).toLowerCase()})`, 'success');
        alertSound('waiter', session.sound_type, session.sound_url);
        alertNotify(
          'waiter',
          `Bestelling #${r.num} klaar`,
          ready.length > 1 ? `${ready.length} bestellingen klaar` : `Tafel ${r.table_name} — ${stationLabel(r.station).toLowerCase()} is klaar`,
          'klj-waiter-ready',
        );
      }
    }
    prevStatusRef.current = new Map(orders.map((o) => [o.id, o.status]));
    // eslint-disable-next-line
  }, [orders]);

  async function doAdvance(o: Order) {
    const next = nextStatus(o.status);
    if (next === null) return;
    markOwnAction(o.id);
    try {
      await updateOrderStatus(o.id, next, undefined, session.id);
      push(`#${o.num} → ${statusLabel(next)}`, 'success');
      void refresh();
    } catch (error) {
      push(`Status van bestelling #${o.num} niet opgeslagen: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  async function confirmSkip() {
    if (!skipConfirm) return;
    const next = nextStatus(skipConfirm.status);
    if (next) {
      markOwnAction(skipConfirm.id);
      try {
        await updateOrderStatus(skipConfirm.id, next, undefined, session.id);
        push(`#${skipConfirm.num} overgeslagen naar ${statusLabel(next)}`, 'info');
        setSkipConfirm(null);
      } catch (error) {
        push(`Overslaan van bestelling #${skipConfirm.num} mislukt: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
        void refresh();
        return;
      }
    }
    setSkipConfirm(null);
    void refresh();
  }

  async function handleRevert(o: Order) {
    const prev = prevStatus(o.status);
    if (prev === null) return;
    markOwnAction(o.id);
    try {
      await updateOrderStatus(o.id, prev, undefined, session.id);
      push(`#${o.num} → ${statusLabel(prev)} (teruggezet)`, 'info');
      void refresh();
    } catch (error) {
      push(`Terugzetten van bestelling #${o.num} mislukt: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  async function handleCancel(o: Order, reason: string) {
    markOwnAction(o.id);
    try {
      await updateOrderStatus(o.id, 'cancelled', reason, session.id);
      setCancelOrder(null);
      push(`#${o.num} geannuleerd`, 'info');
      void refresh();
    } catch (error) {
      push(`Annuleren van bestelling #${o.num} mislukt: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  async function handleEditSave(items: OrderItem[], note?: string) {
    if (!editOrder) return;
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const vakjes = items.reduce((s, i) => s + vakjesFor(i.price, session.vakje_value, i.vakjes_override) * i.qty, 0);
    try {
      await updateOrder(editOrder.id, { items, total, vakjes, note: note || null });
      setEditOrder(null); push('Aangepast'); void refresh();
    } catch (error) {
      push(`Bestelling aanpassen mislukt: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  if (view === 'new') return <NewOrder products={products} vakjeValue={session.vakje_value} waiter={waiterName} boxes={boxes} orders={orders} closed={!!session.closed_at} onBack={() => setView('main')} onSubmit={submitOrder} />;

  const searchResults = q.trim() ? orders.filter((o) => {
    const s = q.toLowerCase();
    return String(o.num).includes(s) || o.table_name.toLowerCase().includes(s) || o.waiter.toLowerCase().includes(s) || o.status.includes(s) || o.items.some((i) => i.name.toLowerCase().includes(s));
  }) : orders;

  // Section labels
  const receivedLabel = 'Verzonden';

  return (
    <div className="min-h-full flex flex-col waiter-touch">
      <header className="sticky top-0 z-30 bg-paper backdrop-blur border-b border-wash">
        <div className="max-w-5xl mx-auto px-3 py-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {view !== 'main' && <button onClick={() => setView('main')} className="btn-ghost p-1.5" aria-label="Terug"><ArrowLeft size={18} /></button>}
          <div className="flex-1 min-w-0">
            <h1 className="font-bold text-sm text-ink truncate">{waiterName}</h1>
            <p className="text-ink text-xs truncate">{session.event_name} · <span className="font-mono">{session.code}</span></p>
          </div>
          <StatusDot status={connStatus} />
          <div className="order-last flex w-full items-center justify-end gap-1.5 sm:order-none sm:w-auto sm:gap-2">
          <AlertControls screen="waiter" sessionId={session.id} role="waiter" name={waiterName} onMessage={(t) => push(t, 'info')} />
          <ThemeToggle compact />
          {view === 'main' ? (
            <>
              <button
                onClick={() => setOnlyMine((v) => !v)}
                className={`px-2.5 py-1.5 text-xs font-semibold transition flex items-center gap-1.5 ${onlyMine ? 'bg-emerald-500/20 text-seeker-dark border border-emerald-500/40' : 'btn-ghost'}`}
                title="Toon enkel jouw eigen bestellingen"
                aria-pressed={onlyMine}
              >
                <User size={14} /> {onlyMine ? 'Alleen mij' : 'Iedereen'}
              </button>
              <div className="relative">
              <button onClick={() => setMoreOpen((v) => !v)} className="btn-ghost p-1.5" aria-label="Meer opties" aria-expanded={moreOpen}><MoreVertical size={18} /></button>
              {moreOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} />
                  <div className="absolute right-0 top-full mt-1 z-50 card p-1.5 flex flex-col gap-0.5 min-w-[200px]">
                    <MoreBtn icon={<Search size={14} />} label="Zoeken" onClick={() => { setView('search'); setMoreOpen(false); }} />
                    <MoreBtn icon={<History size={14} />} label="Laatste" onClick={() => { setView('history'); setMoreOpen(false); }} />
                    <MoreBtn icon={<BarChart3 size={14} />} label="Mijn statistieken" onClick={() => { setView('stats'); setMoreOpen(false); }} />
                    <div className="border-t border-wash my-1" />
                    <MoreBtn icon={<LogOut size={14} />} label="Uitloggen" onClick={onLeave} danger />
                  </div>
                </>
              )}
            </div>
            </>
          ) : (
            <button onClick={onLeave} className="btn-ghost p-1.5" aria-label="Uitloggen"><LogOut size={18} /></button>
          )}
          </div>
        </div>
      </header>

      <AudioBlockedBanner screen="waiter" />

      {session.closed_at && (
        <div className="bg-red-500/15 border-b border-red-500/30 text-danger-dark text-xs px-3 py-2 text-center">
          Het evenement is afgesloten. Je kunt geen nieuwe bestellingen meer versturen — vraag de host om het te heropenen.
        </div>
      )}

      <main className="flex-1 max-w-5xl mx-auto w-full p-3 pb-24">
        {view === 'main' && (
          <div className="grid md:grid-cols-2 gap-3">
            {/* Received / Sent */}
            <section>
              <h2 className="section-title mb-2 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> {receivedLabel} ({receivedGroups.length})
              </h2>
              <div className="flex flex-col gap-2">
                {receivedGroups.map((g) => (
                  <OrderGroupFrame key={g.key} group={g}>
                    {g.rows.filter((o) => o.status !== 'cancelled').map((o) => {
                      const qPos = queuePositionMap.get(o.id) ?? 0;
                      if (o.status !== 'pending') {
                        return (
                          <OrderCard
                            key={o.id}
                            order={o}
                            timers={timers}
                            expanded={expandedIds.has(o.id)}
                            onToggle={() => toggleExpanded(o.id)}
                            onRevert={handleRevert}
                            onDetails={setDetailsOrder}
                            showRevert
                            compact
                          />
                        );
                      }
                      return (
                        <div key={o.id} className="flex flex-col gap-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {o.kitchen_claimed_by ? (
                              <span className="badge bg-sky-500/15 text-hider-dark text-[10px]"><User size={9} /> Bezig: {o.kitchen_claimed_by}</span>
                            ) : qPos === 0 ? (
                              <span className="badge bg-emerald-500/15 text-seeker-dark text-[10px]"><Flame size={9} /> Volgende aan de beurt</span>
                            ) : (
                              <span className="badge bg-amber-500/15 text-flag-dark text-[10px]"><Clock size={9} /> Wachtrij: {qPos} voor jou</span>
                            )}
                          </div>
                          <OrderCard
                            order={o}
                            timers={timers}
                            expanded={expandedIds.has(o.id)}
                            onToggle={() => toggleExpanded(o.id)}
                            onAdvance={handleAdvance}
                            onEdit={setEditOrder}
                            onRevert={handleRevert}
                            onDetails={() => setConfirmOrder(o)}
                            showRevert
                          />
                        </div>
                      );
                    })}
                  </OrderGroupFrame>
                ))}
                {receivedGroups.length === 0 && <p className="text-ink text-xs">Geen bestellingen wachten.</p>}
              </div>
            </section>

            {/* Completed */}
            <section>
              <h2 className="section-title mb-2 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-ink/30" /> Afgerond ({completedGroups.length})
              </h2>
              <div className="flex flex-col gap-2">
                {completedGroups.slice(0, 20).map((g) => (
                  <OrderGroupFrame key={g.key} group={g}>
                    {g.rows.filter((o) => o.status !== 'cancelled').map((o) => (
                      <OrderCard
                        key={o.id}
                        order={o}
                        timers={timers}
                        expanded={expandedIds.has(o.id)}
                        onToggle={() => toggleExpanded(o.id)}
                        onRevert={handleRevert}
                        onDetails={setDetailsOrder}
                        showRevert
                        compact
                      />
                    ))}
                  </OrderGroupFrame>
                ))}
                {completedGroups.length === 0 && <p className="text-ink text-xs">Nog niets afgerond.</p>}
              </div>
            </section>
          </div>
        )}

        {view === 'search' && (
          <div className="flex flex-col gap-2">
            <input className="input" placeholder="Zoek op ordernr, tafel, ober, product..." value={q} onChange={(e) => setQ(e.target.value)} />
            {searchResults.slice(0, 50).map((o) => (
              <OrderCard
                key={o.id}
                order={o}
                timers={timers}
                expanded={expandedIds.has(o.id)}
                onToggle={() => toggleExpanded(o.id)}
                onDetails={setDetailsOrder}
                onEdit={setEditOrder}
                onRevert={handleRevert}
                onAdvance={handleAdvance}
                onCancel={(o) => setCancelOrder(o)}
                showRevert
              />
            ))}
            {searchResults.length === 0 && <EmptyState title="Geen resultaten" />}
          </div>
        )}

        {view === 'history' && (
          <div className="flex flex-col gap-2">
            <h2 className="section-title">Mijn laatste bestellingen</h2>
            {myOrders.slice(0, 30).map((o) => (
              <OrderCard
                key={o.id}
                order={o}
                timers={timers}
                expanded={expandedIds.has(o.id)}
                onToggle={() => toggleExpanded(o.id)}
                onDetails={setDetailsOrder}
                onRevert={handleRevert}
                showRevert
              />
            ))}
            {myOrders.length === 0 && <EmptyState title="Nog geen bestellingen" />}
          </div>
        )}

        {view === 'stats' && (
          <div className="flex flex-col gap-3">
            <div className="card p-3">
              <p className="label">Jouw omzet</p>
              <p className="text-2xl font-bold text-seeker-dark">{fmtEUR(myOrders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + Number(o.total), 0))}</p>
            </div>
            <Stats orders={myOrders} products={products} />
          </div>
        )}
      </main>

      {view === 'main' && (
        <div className="fixed bottom-0 left-0 right-0 z-20 bg-paper backdrop-blur border-t border-wash p-2.5">
          <div className="max-w-5xl mx-auto">
            <button
              onClick={() => setView('new')}
              disabled={!!session.closed_at}
              className="btn-primary w-full py-3 text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-40"
            >
              <Plus size={20} /> {session.closed_at ? 'Evenement afgesloten' : 'Nieuwe bestelling'}
            </button>
          </div>
        </div>
      )}

      {editOrder && <EditOrderModal order={editOrder} products={products} vakjeValue={session.vakje_value} onClose={() => setEditOrder(null)} onSave={handleEditSave} onCancel={(o) => { setEditOrder(null); setCancelOrder(o); }} />}
      {cancelOrder && <CancelModal order={cancelOrder} onClose={() => setCancelOrder(null)} onConfirm={(reason) => handleCancel(cancelOrder, reason)} />}
      {detailsOrder && <DetailsModal order={detailsOrder} vakjeValue={session.vakje_value} onClose={() => setDetailsOrder(null)} />}

      {/* Bestelbevestiging (heropendbaar vanuit open bestellingen) — live data */}
      {confirmOrder && (() => {
        const live = orders.find((o) => o.id === confirmOrder.id) ?? confirmOrder;
        const isPending = live.status === 'pending';
        return (
          <OrderConfirmModal
            items={live.items}
            table={live.table_name}
            orderNum={live.num || undefined}
            vakjeValue={session.vakje_value}
            queueAhead={isPending ? queueAhead(orders.filter((o) => (o.station ?? 'drink') === (live.station ?? 'drink')), live) : null}
            claimedBy={isPending ? live.kitchen_claimed_by ?? null : null}
            onClose={() => setConfirmOrder(null)}
          />
        );
      })()}

      {/* Keuken-overslaan waarschuwing */}
      {skipConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="card w-full max-w-md p-6 animate-pop">
            <div className="flex items-center justify-center mb-4">
              <div className="w-14 h-14 rounded-full bg-amber-500/15 text-flag-dark flex items-center justify-center"><AlertTriangle size={28} /></div>
            </div>
            <h3 className="text-lg font-bold text-ink text-center mb-2">Keuken overslaan?</h3>
            <p className="text-ink text-sm text-center mb-6">
              De keuken heeft deze bestelling nog niet afgerond.
              <br />Ben je zeker dat je deze stap wilt overslaan?
              <br /><span className="text-ink text-xs">Bestelling #{skipConfirm.num} (tafel {skipConfirm.table_name}) → {statusLabel(nextStatus(skipConfirm.status)!)}</span>
            </p>
            <div className="flex gap-2">
              <button onClick={() => setSkipConfirm(null)} className="btn-ghost flex-1 min-h-[52px] py-3 text-base">Annuleren</button>
              <button onClick={confirmSkip} className="btn-warn flex-1 min-h-[52px] py-3 text-base">Ja, overslaan</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MoreBtn({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={`flex items-center gap-2.5 px-3 py-2 text-sm text-left transition hover:bg-wash ${danger ? 'text-danger-dark' : 'text-ink'}`}>
      {icon} {label}
    </button>
  );
}
