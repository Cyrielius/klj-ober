import { useState, useEffect, useMemo, useRef } from 'react';
import { createRoot as ReactDOMCreateRoot } from 'react-dom/client';
import { LogOut, ListOrdered, UtensilsCrossed, BarChart3, Settings, Plus, QrCode, Download, Upload, ArrowUp, ArrowDown, Users, Smartphone, Flame, Package } from 'lucide-react';
import type { Session, Product, ProductAvailability, Station, Order, OrderItem, Box, BoxItem, KitchenWorker } from '../lib/types';
import { errorMessage, fmtEUR, waitMinutes, statusLabel, nextStatus, prevStatus, groupOrders, groupBucket, mergeGroupRows, groupKey, fmtCountdown, worksIn, vakjesFor } from '../lib/utils';
import { OrderGroupFrame } from '../components/OrderGroupFrame';
import { fetchProducts, fetchOrders, updateOrderStatus, updateOrder, upsertProduct, deleteProduct, reorderProducts, updateSession, fetchPrintQueue, deletePrintJob, fetchOrderWithSiblings, fetchBoxes, createBox, deleteBox, fetchKitchenWorkers, addKitchenWorker, deleteKitchenWorker, setKitchenWorkerWorking, getSessionPin } from '../lib/db';
import { OrderCard, type TimerThresholds } from '../components/OrderCard';
import { Stats, downloadBackup } from '../components/Stats';
import { Modal } from '../components/Modal';
import { Receipt } from '../components/Receipt';
import { QRCode } from '../components/QRCode';
import { EditOrderModal, CancelModal, DetailsModal } from '../components/OrderModals';
import { ProductModal, SettingsModal, UsersModal } from '../components/AdminModals';
import { useToast } from '../components/Toast';
import { ThemePicker, ThemeToggle } from '../components/ThemeControls';
import { StatusDot } from '../components/ui';
import { useRealtime } from '../lib/useRealtime';
import { connectUSBPrinter, connectSerialPrinter, connectDymoPrinter, disconnectPrinter, isPrinterConnected, isDymoConnected, isWebUSBSupported, isWebSerialSupported, printReceiptThermal, printQRCodes, onPrinterChange } from '../lib/printer';
import { Printer, Usb, Cable, CheckCircle2, XCircle, Tag, X } from 'lucide-react';
import { AlertControls, AudioBlockedBanner } from '../components/AlertControls';
import { useAlertPrefs, alertSound, alertNotify } from '../lib/alerts';
import { useLiveSession } from '../lib/useLiveSession';

type Tab = 'orders' | 'products' | 'boxen' | 'keuken' | 'stats' | 'settings';
type BoxWithItems = Box & { box_items: (BoxItem & { product?: Product })[] };
type ConnStatus = 'online' | 'sync' | 'offline';

interface Props {
  session: Session;
  onLeave: () => void;
  connStatus: ConnStatus;
}

export function HostDashboard({ session, onLeave, connStatus }: Props) {
  const { push } = useToast();
  const [tab, setTab] = useState<Tab>('orders');
  const [products, setProducts] = useState<Product[]>([]);
  const [boxes, setBoxes] = useState<BoxWithItems[]>([]);
  const [kitchenWorkers, setKitchenWorkers] = useState<KitchenWorker[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [showPin, setShowPin] = useState(false);
  const [hostPin, setHostPin] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const { sound, toggleSound } = useAlertPrefs('host');
  // Welke bestellingen al gemeld zijn (null = eerste keer laden: dan niets melden)
  const alertedIdsRef = useRef<Set<string> | null>(null);
  const [editOrder, setEditOrder] = useState<Order | null>(null);
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [detailsOrder, setDetailsOrder] = useState<Order | null>(null);
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [productModal, setProductModal] = useState<{ open: boolean; product?: Product }>({ open: false });
  const [settingsModal, setSettingsModal] = useState(false);
  const [closeModal, setCloseModal] = useState(false);
  const [usersModal, setUsersModal] = useState(false);
  const [, setKnownOrderIds] = useState<Set<string>>(new Set());
  const [currentSession, setCurrentSession] = useLiveSession(session);
  const [printerConnected, setPrinterConnected] = useState(isPrinterConnected());
  const [dymoConnected, setDymoConnected] = useState(isDymoConnected());

  // Houd de UI in sync met de printer-verbindingsstatus.
  useEffect(() => onPrinterChange((ok) => { setPrinterConnected(ok); setDymoConnected(isDymoConnected()); }), []);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const toggleExpanded = (id: string) => setExpandedIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const joinUrl = `${location.origin}${import.meta.env.BASE_URL ?? '/'}?code=${currentSession.code}`;

  // De PIN staat niet meer in de sessierij; enkel de host mag hem opvragen.
  useEffect(() => {
    let alive = true;
    getSessionPin(currentSession.id).then((p) => { if (alive) setHostPin(p); }).catch(() => {});
    return () => { alive = false; };
  }, [currentSession.id]);

  const timers: TimerThresholds = {
    yellow: currentSession.timer_yellow ?? 5,
    orange: currentSession.timer_orange ?? 8,
    red: currentSession.timer_red ?? 10,
    critical: currentSession.timer_critical ?? 15,
  };

  const waiterNames = useMemo(() => Array.from(new Set(orders.map((o) => o.waiter))).sort(), [orders]);

  async function refresh() {
    try {
      const [ps, os] = await Promise.all([fetchProducts(currentSession.id), fetchOrders(currentSession.id)]);
      setProducts(ps);

      // Nieuwe bestellingen melden met geluid + melding (eenmaal per bestelling, ook de allereerste)
      const known = alertedIdsRef.current;
      if (known) {
        const fresh = os.filter((o) => o.status === 'pending' && !known.has(o.id));
        if (fresh.length > 0) {
          const groups = groupOrders(fresh);
          const first = groups[0];
          alertSound('host', currentSession.sound_type, currentSession.sound_url);
          push(`${groups.length} nieuwe bestelling(en)`, 'success');
          alertNotify(
            'host',
            `Nieuwe bestelling #${first.num}`,
            groups.length > 1 ? `${groups.length} nieuwe bestellingen binnengekomen` : `Bestelling #${first.num} van ${first.waiter} — tafel ${first.table_name}`,
            'klj-new-order',
          );
        }
      }
      alertedIdsRef.current = new Set([...(known ?? []), ...os.map((o) => o.id)]);
      setOrders(os);
      fetchBoxes(currentSession.id).then(setBoxes).catch(() => {});
      fetchKitchenWorkers(currentSession.id).then(setKitchenWorkers).catch(() => {});
    } catch { /* verversen mislukt; volgende ronde opnieuw */ }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { refresh(); }, [currentSession.id]);

  useRealtime(currentSession.id, refresh, processPrintQueue, undefined);

  const printLockRef = useRef(false);
  async function processPrintQueue() {
    if (printLockRef.current) return;
    printLockRef.current = true;
    try {
      const jobs = await fetchPrintQueue(currentSession.id);
      for (const job of jobs) {
        const rows = await fetchOrderWithSiblings(job.order_id);
        if (rows.length) {
          await autoPrintReceipt(mergeGroupRows(rows));
        }
        await deletePrintJob(job.id);
      }
    } catch { /* ignore */ }
    finally { printLockRef.current = false; }
  }

  // Forgotten order alerts
  useEffect(() => {
    const t = setInterval(() => {
      const stale = orders.filter((o) => o.status === 'pending' && waitMinutes(o.created_at) >= timers.critical);
      if (stale.length > 0) {
        const ids = new Set(stale.map((o) => o.id));
        setKnownOrderIds((prev) => {
          const freshAlerts = stale.filter((o) => !prev.has(o.id));
          if (freshAlerts.length > 0) {
            push(`Mogelijk vergeten: #${freshAlerts[0].num}`, 'error');
            return new Set([...prev, ...ids]);
          }
          return prev;
        });
      }
    }, 30000);
    return () => clearInterval(t);
  }, [orders, push, timers.critical]);

  // Auto-refresh on visibility
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    const t = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 5000);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); clearInterval(t); };
    // eslint-disable-next-line
  }, [currentSession.id]);

  // Een bestelling kan uit twee delen bestaan (drank + eten): sectie volgt de hele bestelling.
  const sortedOrders = useMemo(() => {
    const groups = groupOrders(orders);
    const latest = (g: ReturnType<typeof groupOrders>[number]) => g.rows.reduce((m, r) => { const x = r.picked_up_at || r.updated_at; return x > m ? x : m; }, '');
    const pending = groups.filter((g) => groupBucket(g) === 'open').sort((a, b) => a.created_at.localeCompare(b.created_at));
    const completed = groups.filter((g) => groupBucket(g) === 'completed').sort((a, b) => latest(b).localeCompare(latest(a)));
    const cancelled = groups.filter((g) => groupBucket(g) === 'cancelled').sort((a, b) => b.num - a.num);
    return { pending, completed, cancelled };
  }, [orders]);

  /** Alle delen van een bestelling in een sectie, als één kader. */
  function renderGroup(g: ReturnType<typeof groupOrders>[number], opts: { compact?: boolean; interactive?: boolean }) {
    return (
      <OrderGroupFrame key={g.key} group={g}>
        {g.rows.filter((o) => opts.interactive ? o.status !== 'cancelled' : true).map((o) => (
          <OrderCard
            key={o.id}
            order={o}
            timers={timers}
            expanded={expandedIds.has(o.id)}
            onToggle={() => toggleExpanded(o.id)}
            onAdvance={o.status === 'cancelled' ? undefined : handleAdvance}
            onRevert={handleRevert}
            onEdit={o.status === 'pending' ? setEditOrder : undefined}
            onCancel={o.status === 'pending' ? setCancelOrder : undefined}
            onPrint={printReceiptGroup}
            onDetails={setDetailsOrder}
            showRevert={o.status !== 'cancelled'}
            compact={opts.compact || o.status !== 'pending' && !opts.interactive}
          />
        ))}
      </OrderGroupFrame>
    );
  }

  async function handleAdvance(o: Order) {
    const next = nextStatus(o.status);
    if (next === null) return;
    try {
      await updateOrderStatus(o.id, next, undefined, currentSession.id);
      push(`#${o.num} → ${statusLabel(next)}`, 'success');
    } catch (error) {
      push(`Status van bestelling #${o.num} niet opgeslagen: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  async function handleRevert(o: Order) {
    const prev = prevStatus(o.status);
    if (prev === null) return;
    try {
      await updateOrderStatus(o.id, prev, undefined, currentSession.id);
      push(`#${o.num} → ${statusLabel(prev)} (teruggezet)`, 'info');
    } catch (error) {
      push(`Terugzetten van bestelling #${o.num} mislukt: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  async function handleCancel(o: Order, reason: string) {
    try {
      await updateOrderStatus(o.id, 'cancelled', reason, currentSession.id);
      setCancelOrder(null);
      push(`#${o.num} geannuleerd`, 'info');
    } catch (error) {
      push(`Annuleren van bestelling #${o.num} mislukt: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  async function handleEditSave(items: OrderItem[], note?: string) {
    if (!editOrder) return;
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const vakjes = items.reduce((s, i) => s + vakjesFor(i.price, currentSession.vakje_value, i.vakjes_override) * i.qty, 0);
    try {
      await updateOrder(editOrder.id, { items, total, vakjes, note: note || null });
      setEditOrder(null);
      push('Bestelling aangepast', 'success');
    } catch (error) {
      push(`Bestelling aanpassen mislukt: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  async function handleProductSave(p: Partial<Product> & { session_id: string }) {
    await upsertProduct(p);
    setProductModal({ open: false });
    refresh();
    push('Product opgeslagen', 'success');
  }

  async function handleReorder(idx: number, dir: -1 | 1) {
    const next = [...products];
    const j = idx + dir;
    if (j < 0 || j >= next.length) return;
    [next[idx], next[j]] = [next[j], next[idx]];
    const ids = next.map((p) => p.id);
    setProducts(next);
    try { await reorderProducts(ids); } catch { refresh(); }
  }

  const openGroupCount = useMemo(() => groupOrders(orders).filter((g) => groupBucket(g) === 'open').length, [orders]);

  async function handleCloseEvent() {
    const closed_at = new Date().toISOString();
    try {
      await updateSession(currentSession.id, { closed_at });
      setCurrentSession((s) => ({ ...s, closed_at }));
      setCloseModal(false);
    } catch (e: unknown) {
      push('Afsluiten mislukt: ' + (e instanceof Error ? e.message : 'onbekende fout'), 'error');
      return;
    }
    // Back-up: verse gegevens ophalen zodat er niets ontbreekt. Het evenement is al
    // afgesloten; een fout bij het downloaden mag dat niet als "niet afgesloten" tonen.
    try {
      const fresh = await fetchOrders(currentSession.id);
      downloadBackup(fresh, products, currentSession.event_name);
      push('Evenement afgesloten — back-up gedownload', 'success');
    } catch (e: unknown) {
      push('Evenement afgesloten, maar de back-up downloaden mislukte: ' + (e instanceof Error ? e.message : 'onbekende fout'), 'error');
    }
  }

  async function handleReopenEvent() {
    try {
      await updateSession(currentSession.id, { closed_at: null });
      setCurrentSession((s) => ({ ...s, closed_at: null }));
      push('Evenement heropend — bestellen kan weer', 'success');
    } catch (e: unknown) {
      push('Heropenen mislukt: ' + errorMessage(e), 'error');
    }
  }

  async function handleSettingsSave(patch: Partial<Session>, keepOpen = false) {
    try {
      await updateSession(currentSession.id, patch);
      setCurrentSession((s) => ({ ...s, ...patch }));
      if (!keepOpen) setSettingsModal(false);
      push('Instellingen opgeslagen', 'success');
    } catch (e: unknown) {
      push('Opslaan mislukt: ' + errorMessage(e), 'error');
    }
  }

  // Eén bon per bestelling: drank en eten staan samen op de bon.
  function groupRowsOf(o: Order): Order[] {
    return orders.filter((r) => groupKey(r) === groupKey(o));
  }

  async function printReceipt(o: Order) {
    setPrintOrder(null);
    const res = await printReceiptThermal(o, currentSession.vakje_value, currentSession.logo_url);
    if (res !== 'blocked') push(`Bon #${o.num} afgedrukt`, 'success');
  }

  async function printReceiptGroup(o: Order) {
    await printReceipt(mergeGroupRows(groupRowsOf(o)));
  }

  function handlePrintQRCodes() {
    printQRCodes([
      { url: `${joinUrl}&role=waiter`, title: 'Ober', desc: 'Scan om als ober te verbinden' },
      { url: `${joinUrl}&role=kitchen&station=drink`, title: 'Keuken drank', desc: 'Scan om als drank-keuken te verbinden (computer of tablet)' },
      { url: `${joinUrl}&role=kitchen&station=food`, title: 'Keuken eten', desc: 'Scan om als eten-keuken te verbinden (computer of tablet)' },
    ], currentSession.logo_url);
  }

  async function autoPrintReceipt(o: Order) {
    // Thermische printer: stuur ESC/POS bytes direct naar de printer.
    // Werkt volledig automatisch — geen knop, geen venster, geen "enter".
    if (isPrinterConnected()) {
      try {
        await printReceiptThermal(o, currentSession.vakje_value, currentSession.logo_url);
        push(`Bon #${o.num} afgedrukt`, 'success');
        return;
      } catch (err: unknown) {
        push(`Printen mislukt: ${errorMessage(err, 'onbekend')}`, 'error');
      }
    }
    // Fallback: toon de mooie bon in een browser-venster en druk af.
    const holder = document.createElement('div');
    holder.style.position = 'fixed';
    holder.style.left = '-9999px';
    holder.style.top = '0';
    const root = ReactDOMCreateRoot(holder);
    document.body.appendChild(holder);
    root.render(<Receipt order={o} vakjeValue={currentSession.vakje_value} logoUrl={currentSession.logo_url} />);
    setTimeout(() => {
      const el = holder.querySelector('#receipt') || holder.firstElementChild;
      if (el) {
        const w = window.open('', '_blank', 'width=360,height=700');
        if (w) {
          w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Bon #${o.num}</title>
          <style>
            @page { size: 80mm auto; margin: 0; }
            * { margin: 0; padding: 0; box-sizing: border-box; }
            html, body { background: #fff; width: 80mm; }
            img { max-width: 100%; }
          </style></head><body>${el.outerHTML}</body></html>`);
          w.document.close();
          w.focus();
          setTimeout(() => { w.print(); }, 300);
        } else {
          push(`Bon #${o.num}: pop-up geblokkeerd (verbind een directe printer of sta pop-ups toe)`, 'error');
        }
      }
      setTimeout(() => { root.unmount(); holder.remove(); }, 1500);
    }, 200);
  }

  async function handleConnectUSB() {
    try {
      await connectUSBPrinter();
      push('USB-printer verbonden', 'success');
    } catch (e: unknown) {
      push(`Verbinden mislukt: ${errorMessage(e, 'onbekend')}`, 'error');
    }
  }

  async function handleConnectDymo() {
    try {
      await connectDymoPrinter();
      push('Dymo-labelprinter verbonden', 'success');
    } catch (e: unknown) {
      push(`Verbinden mislukt: ${errorMessage(e, 'onbekend')}`, 'error');
    }
  }

  async function handleConnectSerial() {
    try {
      await connectSerialPrinter();
      push('Seriële printer verbonden', 'success');
    } catch (e: unknown) {
      push(`Verbinden mislukt: ${errorMessage(e, 'onbekend')}`, 'error');
    }
  }

  async function handleDisconnectPrinter() {
    try {
      await disconnectPrinter();
      push('Printer losgekoppeld', 'info');
    } catch { /* ignore */ }
  }

  const tabs: { id: Tab; label: string; icon: typeof ListOrdered }[] = [
    { id: 'orders', label: 'Bestellingen', icon: ListOrdered },
    { id: 'products', label: 'Producten', icon: UtensilsCrossed },
    { id: 'boxen', label: 'Boxen', icon: Package },
    { id: 'keuken', label: 'Keuken', icon: Users },
    { id: 'stats', label: 'Statistieken', icon: BarChart3 },
    { id: 'settings', label: 'Instellingen', icon: Settings },
  ];

  const pendingLabel = 'Verzonden';

  return (
    <div className="min-h-full flex flex-col">
      <header className="sticky top-0 z-30 bg-paper backdrop-blur border-b border-wash">
        <div className="max-w-6xl mx-auto px-3 py-2.5 flex items-center gap-2 flex-wrap">
          <div className="flex-1 min-w-0">
            <h1 className="text-sm font-bold text-ink truncate">{currentSession.event_name}</h1>
            <p className="text-ink text-xs">Sessie <span className="font-mono tracking-wider text-ink">{currentSession.code}</span></p>
          </div>
          <div className="host-head-actions flex items-center gap-1.5">
            <StatusDot status={connStatus} />
            <ThemeToggle compact />
            <AlertControls screen="host" sessionId={currentSession.id} role="host" onMessage={(t) => push(t, 'info')} />
            <button onClick={() => setShowPin((s) => !s)} className="btn-ghost px-2 py-1.5 text-xs font-mono" title="Host PIN">{showPin ? (hostPin ?? '••••') : '••••'}</button>
            <button onClick={() => setShowQr(true)} className="btn-ghost p-1.5" title="QR-codes"><QrCode size={16} /></button>
            <button onClick={onLeave} className="btn-ghost p-1.5"><LogOut size={16} /></button>
          </div>
        </div>
        <nav className="host-tabs max-w-6xl mx-auto px-3 flex overflow-x-auto">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${tab === t.id ? 'border-seeker text-seeker-dark' : 'border-transparent text-mute hover:text-ink'}`}>
              <t.icon size={14} /> {t.label}
            </button>
          ))}
        </nav>
      </header>

      <AudioBlockedBanner screen="host" />

      {currentSession.closed_at && (
        <div className="bg-red-500/15 border-b border-red-500/30 px-3 py-2 flex items-center justify-center gap-3 flex-wrap text-xs text-danger-dark">
          <span>Evenement afgesloten — obers kunnen geen nieuwe bestellingen meer versturen.</span>
          <button onClick={handleReopenEvent} className="btn-ghost px-2.5 py-1 text-xs">Heropenen</button>
          <button onClick={() => downloadBackup(orders, products, currentSession.event_name)} className="btn-ghost px-2.5 py-1 text-xs">Back-up opnieuw downloaden</button>
        </div>
      )}

      <main className="flex-1 max-w-6xl mx-auto w-full p-3">
        {tab === 'orders' && (
          <div className="flex flex-col gap-4">
            <section>
              <h2 className="section-title mb-2">{pendingLabel} — {sortedOrders.pending.length}</h2>
              <div className="grid md:grid-cols-2 gap-2 items-start">
                {sortedOrders.pending.map((g) => renderGroup(g, { interactive: true }))}
              </div>
              {sortedOrders.pending.length === 0 && <p className="text-ink text-xs">Geen open bestellingen.</p>}
            </section>
            {sortedOrders.completed.length > 0 && (
              <section>
                <h2 className="section-title mb-2">Afgerond — {sortedOrders.completed.length}</h2>
                <div className="grid md:grid-cols-2 gap-2 items-start">
                  {sortedOrders.completed.slice(0, 20).map((g) => renderGroup(g, { compact: true }))}
                </div>
              </section>
            )}
            {sortedOrders.cancelled.length > 0 && (
              <section>
                <h2 className="section-title mb-2">Geannuleerd — {sortedOrders.cancelled.length}</h2>
                <div className="grid md:grid-cols-2 gap-2 items-start">
                  {sortedOrders.cancelled.slice(0, 10).map((g) => g.rows.map((o) => (
                    <OrderCard key={o.id} order={o} expanded={expandedIds.has(o.id)} onToggle={() => toggleExpanded(o.id)} onDetails={setDetailsOrder} compact />
                  )))}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'products' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-base font-bold text-ink">Producten — {products.length}</h2>
              <div className="flex gap-1.5 flex-wrap">
                <button onClick={() => exportProducts(products)} className="btn-ghost px-2.5 py-1.5 text-xs"><Download size={14} /> Exporteren</button>
                <label className="btn-ghost px-2.5 py-1.5 text-xs cursor-pointer flex items-center gap-1.5">
                  <Upload size={14} /> Importeren
                  <input type="file" accept=".json" className="hidden" onChange={(e) => importProducts(e, currentSession.id, products.length, () => refresh(), push)} />
                </label>
                <button onClick={() => setProductModal({ open: true })} className="btn-primary px-3 py-1.5 text-xs"><Plus size={14} /> Product</button>
              </div>
            </div>

            {/* Op een gsm: één kaart per product. Op grotere schermen: de tabel hieronder. */}
            <div className="flex flex-col gap-2 md:hidden">
              {products.map((p, idx) => {
                const avail = p.availability || (p.available ? 'available' : 'unavailable');
                return (
                  <div key={p.id} className="card p-3 flex flex-col gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {p.photo_url ? (
                        <img src={p.photo_url} alt="" className="w-8 h-8 rounded object-cover flex-none" onError={(e) => (e.currentTarget.style.display = 'none')} />
                      ) : (
                        <span className="text-xl flex-none">{p.emoji}</span>
                      )}
                      <span className="font-semibold text-sm text-ink truncate flex-1 min-w-0">{p.name}</span>
                      <span className="text-seeker-dark font-bold text-sm flex-none">{fmtEUR(Number(p.price))}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {avail === 'available' && <span className="badge bg-emerald-500/15 text-seeker-dark">Beschikbaar</span>}
                      {avail === 'unavailable' && <span className="badge bg-amber-500/15 text-flag-dark">Niet beschikbaar</span>}
                      {avail === 'hidden' && <span className="badge bg-wash text-ink">Verborgen</span>}
                      <span className="badge bg-wash text-ink">{p.station === 'food' ? '🍟 Eten' : '🥤 Drank'}{p.station === 'food' && p.prep_seconds ? ` · ${fmtCountdown(p.prep_seconds)}` : ''}</span>
                      <span className="badge bg-wash text-ink">{p.category}</span>
                      <span className="badge bg-wash text-ink">{p.vakjes_override != null ? `${p.vakjes_override} vakjes (vast)` : 'Vakjes auto'}</span>
                      {p.cost_price != null && <span className="badge bg-wash text-ink">Inkoop {fmtEUR(Number(p.cost_price))} (+{fmtEUR(Number(p.price) - Number(p.cost_price))})</span>}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => handleReorder(idx, -1)} disabled={idx === 0} className="btn-ghost min-h-[40px] min-w-[44px] disabled:opacity-20" aria-label="Omhoog"><ArrowUp size={14} /></button>
                      <button onClick={() => handleReorder(idx, 1)} disabled={idx === products.length - 1} className="btn-ghost min-h-[40px] min-w-[44px] disabled:opacity-20" aria-label="Omlaag"><ArrowDown size={14} /></button>
                      <span className="flex-1" />
                      <button onClick={() => setProductModal({ open: true, product: p })} className="btn-ghost px-3 py-2 text-xs">Wijzig</button>
                      <button
                        onClick={async () => { if (confirm(`"${p.name}" verwijderen?`)) { await deleteProduct(p.id); refresh(); } }}
                        className="btn-danger px-3 py-2 text-xs"
                      >
                        Verwijder
                      </button>
                    </div>
                  </div>
                );
              })}
              {products.length === 0 && <p className="text-ink text-sm p-4 text-center card">Nog geen producten. Voeg er een paar toe.</p>}
            </div>

            {/* Products table — clean, compact, no overlapping (grotere schermen) */}
            <div className="card overflow-x-auto hidden md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-wash">
                    <th className="text-left p-2.5 section-title font-semibold">Volgorde</th>
                    <th className="text-left p-2.5 section-title font-semibold">Product</th>
                    <th className="text-left p-2.5 section-title font-semibold">Prijs</th>
                    <th className="text-left p-2.5 section-title font-semibold">Inkoop</th>
                    <th className="text-left p-2.5 section-title font-semibold">Keuken</th>
                    <th className="text-left p-2.5 section-title font-semibold">Categorie</th>
                    <th className="text-left p-2.5 section-title font-semibold">Vakjes</th>
                    <th className="text-left p-2.5 section-title font-semibold">Zichtbaarheid</th>
                    <th className="text-right p-2.5 section-title font-semibold">Acties</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p, idx) => {
                    const avail = p.availability || (p.available ? 'available' : 'unavailable');
                    return (
                      <tr key={p.id} className="border-b border-wash hover:bg-wash transition">
                        <td className="p-2.5">
                          <div className="flex flex-col gap-0.5">
                            <button onClick={() => handleReorder(idx, -1)} disabled={idx === 0} className="text-ink hover:text-ink disabled:opacity-20"><ArrowUp size={12} /></button>
                            <button onClick={() => handleReorder(idx, 1)} disabled={idx === products.length - 1} className="text-ink hover:text-ink disabled:opacity-20"><ArrowDown size={12} /></button>
                          </div>
                        </td>
                        <td className="p-2.5">
                          <div className="flex items-center gap-2">
                            {p.photo_url ? (
                              <img src={p.photo_url} alt="" className="w-8 h-8 rounded object-cover flex-none" onError={(e) => (e.currentTarget.style.display = 'none')} />
                            ) : (
                              <span className="text-xl flex-none">{p.emoji}</span>
                            )}
                            <span className="font-medium text-ink truncate">{p.name}</span>
                          </div>
                        </td>
                        <td className="p-2.5 text-seeker-dark">{fmtEUR(Number(p.price))}</td>
                        <td className="p-2.5 text-ink">
                          {p.cost_price != null ? (
                            <span className="whitespace-nowrap">{fmtEUR(Number(p.cost_price))} <span className="text-hider-dark text-xs">(+{fmtEUR(Number(p.price) - Number(p.cost_price))})</span></span>
                          ) : <span className="text-ink">—</span>}
                        </td>
                        <td className="p-2.5 text-ink whitespace-nowrap">
                          {p.station === 'food' ? '🍟 Eten' : '🥤 Drank'}
                          {p.station === 'food' && p.prep_seconds ? <span className="text-flag-dark text-xs"> · {fmtCountdown(p.prep_seconds)}</span> : null}
                        </td>
                        <td className="p-2.5 text-ink">{p.category}</td>
                        <td className="p-2.5 text-ink">{p.vakjes_override != null ? `${p.vakjes_override} (vast)` : 'auto'}</td>
                        <td className="p-2.5">
                          {avail === 'available' && <span className="badge bg-emerald-500/15 text-seeker-dark">Beschikbaar</span>}
                          {avail === 'unavailable' && <span className="badge bg-amber-500/15 text-flag-dark">Niet beschikbaar</span>}
                          {avail === 'hidden' && <span className="badge bg-wash text-ink">Verborgen</span>}
                        </td>
                        <td className="p-2.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button onClick={() => setProductModal({ open: true, product: p })} className="btn-ghost px-2 py-1 text-xs">Wijzig</button>
                            <button
                              onClick={async () => { if (confirm(`"${p.name}" verwijderen?`)) { await deleteProduct(p.id); refresh(); } }}
                              className="btn-danger px-2 py-1 text-xs"
                            >
                              Verwijder
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {products.length === 0 && <p className="text-ink text-sm p-4 text-center">Nog geen producten. Voeg er een paar toe.</p>}
            </div>
          </div>
        )}

        {tab === 'boxen' && (
          <BoxenTab boxes={boxes} products={products} sessionId={currentSession.id} onRefresh={refresh} push={push} />
        )}

        {tab === 'keuken' && (
          <KeukenTab workers={kitchenWorkers} sessionId={currentSession.id} onRefresh={refresh} push={push} />
        )}

        {tab === 'stats' && <Stats orders={orders} products={products} />}

        {tab === 'settings' && (
          <div className="flex flex-col gap-2 max-w-md">
            <div className="card p-3">
              <p className="text-sm font-bold text-ink">Weergave op dit toestel</p>
              <p className="mt-1 mb-3 text-xs text-mute">Alleen deze gsm of browser verandert. De instelling geldt voor dit volledige bestelsysteem op dit toestel.</p>
              <ThemePicker />
            </div>
            {/* Printer-statuskaart */}
            <div className="card p-3">
              <div className="flex items-center justify-between mb-2">
                <p className="font-semibold text-sm text-ink flex items-center gap-2"><Printer size={14} /> Bonprinter</p>
                {printerConnected ? (
                  <span className="badge bg-emerald-500/15 text-seeker-dark flex items-center gap-1"><CheckCircle2 size={12} /> Verbonden</span>
                ) : (
                  <span className="badge bg-wash text-ink flex items-center gap-1"><XCircle size={12} /> Niet verbonden</span>
                )}
              </div>
              <p className="text-ink text-xs mb-2.5">
                {printerConnected
                  ? 'Printer verbonden. Druk een bon af met de printknop bij een bestelling.'
                  : 'Verbind een thermische bonprinter (ESC/POS) of een Dymo-labelprinter om bonnen rechtstreeks af te drukken.'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {!printerConnected ? (
                  <>
                    {isWebUSBSupported() && (
                      <button onClick={handleConnectUSB} className="btn-primary px-2.5 py-1.5 text-xs flex items-center gap-1.5"><Usb size={14} /> Thermische USB</button>
                    )}
                    {isWebSerialSupported() && (
                      <button onClick={handleConnectSerial} className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1.5"><Cable size={14} /> Serieel</button>
                    )}
                    {isWebUSBSupported() && (
                      <button onClick={handleConnectDymo} className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1.5"><Tag size={14} /> Dymo-labelprinter</button>
                    )}
                    {!isWebUSBSupported() && !isWebSerialSupported() && (
                      <span className="text-ink text-xs">Deze browser ondersteunt geen directe printer-verbinding. Gebruik Chrome of Edge.</span>
                    )}
                  </>
                ) : (
                  <div className="flex flex-wrap gap-1.5 items-center">
                    {dymoConnected && <span className="badge bg-sky-500/15 text-hider-dark flex items-center gap-1"><Tag size={10} /> Dymo</span>}
                    <button onClick={handleDisconnectPrinter} className="btn-danger px-2.5 py-1.5 text-xs">Loskoppelen</button>
                  </div>
                )}
              </div>
            </div>

            <button onClick={() => setSettingsModal(true)} className="card-hover p-3 text-left">
              <p className="font-semibold text-sm text-ink">Algemeen & timers</p>
              <p className="text-ink text-xs">Evenementnaam, vakjes, timers, geluid</p>
            </button>
            <button onClick={() => setProductModal({ open: true })} className="card-hover p-3 text-left">
              <p className="font-semibold text-sm text-ink">Product toevoegen</p>
              <p className="text-ink text-xs">Nieuw product aanmaken</p>
            </button>
            {currentSession.closed_at ? (
              <button onClick={handleReopenEvent} className="card-hover p-3 text-left border border-red-500/30">
                <p className="font-semibold text-sm text-danger-dark">Evenement heropenen</p>
                <p className="text-ink text-xs">Afgesloten op {new Date(currentSession.closed_at).toLocaleString('nl-BE')} — bestellen kan na heropenen weer.</p>
              </button>
            ) : (
              <button onClick={() => setCloseModal(true)} className="card-hover p-3 text-left">
                <p className="font-semibold text-sm text-ink">Evenement afsluiten</p>
                <p className="text-ink text-xs">Stopt nieuwe bestellingen en downloadt automatisch een back-up (CSV + Excel)</p>
              </button>
            )}
            <button onClick={() => setUsersModal(true)} className="card-hover p-3 text-left">
              <p className="font-semibold text-sm text-ink flex items-center gap-2"><Users size={14} /> Obers</p>
              <p className="text-ink text-xs">{waiterNames.length} ober(s) verbonden</p>
            </button>
          </div>
        )}
      </main>

      {/* Modals */}
      {editOrder && <EditOrderModal order={editOrder} products={products} vakjeValue={currentSession.vakje_value} onClose={() => setEditOrder(null)} onSave={handleEditSave} />}
      {cancelOrder && <CancelModal order={cancelOrder} onClose={() => setCancelOrder(null)} onConfirm={(reason) => handleCancel(cancelOrder, reason)} />}
      {detailsOrder && <DetailsModal order={detailsOrder} onClose={() => setDetailsOrder(null)} />}
      {printOrder && (
        <Modal open onClose={() => setPrintOrder(null)} title="Bonnetje">
          <Receipt order={printOrder} vakjeValue={currentSession.vakje_value} logoUrl={currentSession.logo_url} />
          <button onClick={() => printReceipt(printOrder)} className="btn-primary w-full py-2.5 mt-2 text-sm">Afdrukken</button>
        </Modal>
      )}
      {productModal.open && <ProductModal product={productModal.product} sessionId={currentSession.id} onClose={() => setProductModal({ open: false })} onSave={handleProductSave} />}
      {settingsModal && <SettingsModal session={currentSession} sound={sound} onClose={() => setSettingsModal(false)} onSave={handleSettingsSave} onToggleSound={toggleSound} />}
      {usersModal && <UsersModal waiters={waiterNames} onClose={() => setUsersModal(false)} />}

      <Modal open={closeModal} onClose={() => setCloseModal(false)} title="Evenement afsluiten?">
        <div className="flex flex-col gap-3">
          <p className="text-ink text-sm">
            Obers kunnen daarna geen nieuwe bestellingen meer versturen. Je kunt het evenement altijd weer heropenen.
            Er wordt meteen een back-up gedownload (CSV + Excel) met alle bestellingen, omzet, inkoop en winst.
          </p>
          {openGroupCount > 0 && (
            <p className="text-flag-dark text-sm card p-2.5 border border-amber-500/30">
              Let op: er {openGroupCount === 1 ? 'staat' : 'staan'} nog {openGroupCount} {openGroupCount === 1 ? 'bestelling' : 'bestellingen'} open. De keuken kan die nog afwerken.
            </p>
          )}
          <div className="flex gap-2">
            <button onClick={() => setCloseModal(false)} className="btn-ghost flex-1 py-2.5 text-sm">Annuleren</button>
            <button onClick={handleCloseEvent} className="btn-danger flex-1 py-2.5 text-sm font-semibold">Afsluiten en back-up</button>
          </div>
        </div>
      </Modal>

      <Modal open={showQr} onClose={() => setShowQr(false)} title="Verbinden via QR-code">
        <div className="flex flex-col items-center gap-6">
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-1.5 text-hider-dark text-xs font-semibold"><Smartphone size={14} /> Ober</div>
            <QRCode value={`${joinUrl}&role=waiter`} size={180} />
            <p className="text-ink text-xs text-center">Scan om als ober te verbinden met <span className="font-mono">{currentSession.code}</span>.</p>
          </div>
          <div className="w-full border-t border-wash" />
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-1.5 text-flag-dark text-xs font-semibold"><Flame size={14} /> Keuken drank</div>
            <QRCode value={`${joinUrl}&role=kitchen&station=drink`} size={180} />
            <p className="text-ink text-xs text-center">Scan om als drank-keuken te verbinden met <span className="font-mono">{currentSession.code}</span>.</p>
          </div>
          <div className="w-full border-t border-wash" />
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-1.5 text-flag-dark text-xs font-semibold"><Flame size={14} /> Keuken eten</div>
            <QRCode value={`${joinUrl}&role=kitchen&station=food`} size={180} />
            <p className="text-ink text-xs text-center">Scan om als eten-keuken te verbinden met <span className="font-mono">{currentSession.code}</span>.</p>
          </div>
          <button onClick={handlePrintQRCodes} className="btn-primary px-4 py-2.5 text-sm flex items-center gap-2 w-full justify-center">
            <Printer size={16} /> QR-codes afdrukken
          </button>
        </div>
      </Modal>
    </div>
  );
}

function exportProducts(products: Product[]) {
  const data = products.map((p) => ({
    name: p.name,
    price: Number(p.price),
    emoji: p.emoji,
    category: p.category,
    availability: p.availability || 'available',
    cost_price: p.cost_price ?? null,
    station: p.station ?? 'drink',
    prep_seconds: p.prep_seconds ?? null,
  }));
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `klj-producten-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function importProducts(
  e: React.ChangeEvent<HTMLInputElement>,
  sessionId: string,
  startOrder: number,
  onDone: () => void,
  push: (msg: string, type?: 'success' | 'error' | 'info') => void,
) {
  const file = e.target.files?.[0];
  if (!file) return;
  let imported = 0;
  try {
    const text = await file.text();
    const items: { name: string; price: number; emoji: string; category: string; availability?: string; cost_price?: number | null; cost?: number | null; station?: string; prep_seconds?: number | null; prep_minutes?: number | null }[] = JSON.parse(text);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      await upsertProduct({
        session_id: sessionId,
        name: it.name,
        price: Math.max(0, Number(it.price) || 0),
        emoji: it.emoji || '🛎️',
        category: it.category || 'Overige',
        availability: (it.availability || 'available') as ProductAvailability,
        cost_price: it.cost_price ?? it.cost ?? null,
        station: (['food', 'eten'].includes(String(it.station ?? '').toLowerCase()) ? 'food' : 'drink') as Station,
        prep_seconds: it.prep_seconds ?? (it.prep_minutes != null ? Math.round(Number(it.prep_minutes) * 60) : null),
        sort_order: startOrder + i,
      });
      imported++;
    }
    push(`${imported} product(en) geïmporteerd`, 'success');
  } catch {
    push(imported > 0 ? `Importeren afgebroken na ${imported} product(en)` : 'Importeren mislukt: ongeldig JSON-bestand', 'error');
  } finally {
    if (imported > 0) onDone();
    e.target.value = '';
  }
}

function KeukenTab({ workers, sessionId, onRefresh, push }: {
  workers: KitchenWorker[];
  sessionId: string;
  onRefresh: () => void;
  push: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [newName, setNewName] = useState('');

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      await addKitchenWorker(sessionId, newName.trim());
      setNewName('');
      onRefresh();
      push('Personeelslid toegevoegd', 'success');
    } catch {
      push('Toevoegen mislukt', 'error');
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`"${name}" verwijderen?`)) return;
    await deleteKitchenWorker(id);
    onRefresh();
    push('Personeelslid verwijderd', 'info');
  }

  async function handleToggle(w: KitchenWorker, station: 'drink' | 'food') {
    await setKitchenWorkerWorking(w.id, !worksIn(w, station), station);
    onRefresh();
  }

  const drinkCount = workers.filter((w) => worksIn(w, 'drink')).length;
  const foodCount = workers.filter((w) => worksIn(w, 'food')).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-base font-bold text-ink">Keukenpersoneel — {workers.length}</h2>
        <span className="text-xs text-ink">🥤 {drinkCount} drank · 🍟 {foodCount} eten aan het werk</span>
      </div>
      <p className="text-ink text-xs">Typ de namen van het keukenpersoneel en duid per keuken (drank of eten) aan wie momenteel werkt. Elke keuken verdeelt de taken enkel over de mensen die daar werken.</p>

      <form onSubmit={handleAdd} className="flex gap-2">
        <input
          className="input flex-1"
          placeholder="Naam personeelslid (bv. Tom)"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button type="submit" className="btn-primary px-4 py-2 text-xs flex items-center gap-1.5">
          <Plus size={14} /> Toevoegen
        </button>
      </form>

      {workers.length === 0 && (
        <div className="card border border-dashed border-wash p-8 text-center text-ink">
          <Users size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-xs">Nog geen personeel toegevoegd. Typ een naam hierboven.</p>
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {workers.map((w) => {
          const working = worksIn(w, 'drink') || worksIn(w, 'food');
          return (
            <div key={w.id} className={`card p-3 border transition ${working ? 'border-emerald-500/40' : 'border-wash'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${working ? 'bg-emerald-500/15 text-seeker-dark' : 'bg-wash text-ink'}`}>
                    <Users size={16} />
                  </div>
                  <span className="font-semibold text-ink text-sm truncate">{w.name}</span>
                </div>
                <button onClick={() => handleDelete(w.id, w.name)} className="btn-danger px-2 py-1.5 text-xs shrink-0">
                  <X size={12} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 mt-2.5">
                {(['drink', 'food'] as const).map((st) => {
                  const on = worksIn(w, st);
                  return (
                    <button
                      key={st}
                      onClick={() => handleToggle(w, st)}
                      className={`px-2 py-2 rounded-md text-xs font-semibold transition ${on ? 'bg-emerald-600 text-ink' : 'bg-wash text-ink hover:text-ink'}`}
                    >
                      {st === 'drink' ? '🥤 Drank' : '🍟 Eten'}: {on ? 'werkt' : 'werkt niet'}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BoxenTab({ boxes, products, sessionId, onRefresh, push }: {
  boxes: BoxWithItems[];
  products: Product[];
  sessionId: string;
  onRefresh: () => void;
  push: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [showCreate, setShowCreate] = useState(false);

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Box "${name}" verwijderen?`)) return;
    await deleteBox(id);
    onRefresh();
    push('Box verwijderd', 'info');
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-base font-bold text-ink">Boxen — {boxes.length}</h2>
        <button onClick={() => setShowCreate(true)} className="btn-primary px-3 py-1.5 text-xs"><Plus size={14} /> Box maken</button>
      </div>

      <p className="text-ink text-xs">Boxen bundelen meerdere producten onder 1 knop. De ober ziet 1 knop, de keuken ziet alle items uitgeklapt.</p>

      {boxes.length === 0 && (
        <div className="card border border-dashed border-wash p-8 text-center text-ink">
          <Package size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-xs">Nog geen boxen. Maak er een aan.</p>
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {boxes.map((box) => {
          const itemsTotal = (box.box_items || []).reduce((s: number, bi) => {
            const prod = products.find((p) => p.id === bi.product_id);
            return s + (prod ? Number(prod.price) * bi.quantity : 0);
          }, 0);
          const boxDiscount = Number(box.discount) || 0;
          const finalPrice = Math.max(0, itemsTotal - boxDiscount);
          return (
            <div key={box.id} className="card p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="text-xl">📦</span>
                  <span className="font-semibold text-ink text-sm">{box.name}</span>
                </div>
                <button onClick={() => handleDelete(box.id, box.name)} className="btn-danger px-2 py-1 text-[10px]">Verwijder</button>
              </div>
              <div className="flex items-center gap-2 mb-2">
                {boxDiscount > 0 ? (
                  <>
                    <span className="text-xs text-ink line-through font-mono">{fmtEUR(itemsTotal)}</span>
                    <span className="text-sm font-bold text-seeker-dark font-mono">{fmtEUR(finalPrice)}</span>
                    <span className="badge bg-amber-500/15 text-flag-dark text-[9px]">−{fmtEUR(boxDiscount)}</span>
                  </>
                ) : (
                  <span className="text-sm font-bold text-seeker-dark font-mono">{fmtEUR(itemsTotal)}</span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                {(box.box_items || []).map((bi, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs text-ink">
                    <span className="bg-wash rounded px-1.5 py-0.5 font-mono font-bold">{bi.quantity}×</span>
                    <span>{bi.product?.emoji}</span>
                    <span>{bi.product?.name || '?'}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {showCreate && (
        <BoxModal products={products} sessionId={sessionId} onClose={() => setShowCreate(false)} onSaved={() => { setShowCreate(false); onRefresh(); }} push={push} />
      )}
    </div>
  );
}

function BoxModal({ products, sessionId, onClose, onSaved, push }: {
  products: Product[];
  sessionId: string;
  onClose: () => void;
  onSaved: () => void;
  push: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [discount, setDiscount] = useState('0');
  const [busy, setBusy] = useState(false);

  function toggle(id: string) {
    setSelected((s) => {
      const n = { ...s };
      if (n[id]) { delete n[id]; } else { n[id] = 1; }
      return n;
    });
  }

  function setQty(id: string, qty: number) {
    setSelected((s) => ({ ...s, [id]: Math.max(1, qty) }));
  }

  const itemsTotal = Object.entries(selected).reduce((s, [pid, qty]) => {
    const prod = products.find((p) => p.id === pid);
    return s + (prod ? Number(prod.price) * qty : 0);
  }, 0);
  const discountNum = Math.max(0, Number(discount) || 0);
  const finalPrice = Math.max(0, itemsTotal - discountNum);

  async function handleCreate() {
    if (!name.trim()) return push('Geef de box een naam', 'error');
    if (Object.keys(selected).length === 0) return push('Selecteer minstens 1 product', 'error');
    setBusy(true);
    try {
      const items = Object.entries(selected).map(([product_id, quantity]) => ({ product_id, quantity }));
      await createBox(sessionId, name.trim(), items, discountNum);
      push('Box aangemaakt', 'success');
      onSaved();
    } catch (e: unknown) {
      push('Aanmaken mislukt: ' + errorMessage(e, 'onbekend'), 'error');
    } finally { setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title="Box aanmaken">
      <div className="flex flex-col gap-3">
        <div>
          <label className="label">Naam van de box</label>
          <input className="input mt-1" placeholder="bv. Blonde bieren box" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>

        <div>
          <label className="label">Producten selecteren</label>
          <div className="max-h-64 overflow-y-auto mt-1 flex flex-col gap-1">
            {products.map((p) => {
              const qty = selected[p.id];
              const avail = p.availability || (p.available ? 'available' : 'unavailable');
              if (avail === 'hidden') return null;
              return (
                <div key={p.id} className={`flex items-center gap-2 p-2 rounded-md transition cursor-pointer ${qty ? 'bg-emerald-500/10 border border-emerald-500/30' : 'hover:bg-wash border border-transparent'}`}
                  onClick={() => toggle(p.id)}>
                  <span className="text-lg flex-none">{p.emoji}</span>
                  <span className="flex-1 text-sm text-ink">{p.name}</span>
                  <span className="text-xs text-seeker-dark flex-none">{fmtEUR(Number(p.price))}</span>
                  {qty && (
                    <div className="flex items-center gap-1 flex-none" onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => setQty(p.id, qty - 1)} className="btn-ghost px-1.5 py-0.5 text-xs">−</button>
                      <span className="font-mono text-sm text-ink w-6 text-center">{qty}</span>
                      <button onClick={() => setQty(p.id, qty + 1)} className="btn-ghost px-1.5 py-0.5 text-xs">+</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Discount + price summary */}
        <div className="card p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-ink">Items totaal</span>
            <span className="text-sm font-semibold text-ink font-mono">{fmtEUR(itemsTotal)}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <label className="text-sm text-ink flex items-center gap-1">Korting (€)
              <span className="text-ink text-xs">— bv. 0,50 voor halve euro korting</span>
            </label>
            <input
              className="input w-28 text-right font-mono"
              type="number"
              step="0.05"
              min="0"
              placeholder="0,00"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
            />
          </div>
          <div className="border-t border-wash pt-2 flex items-center justify-between gap-3">
            <span className="text-sm text-ink font-semibold">Box prijs</span>
            <div className="flex items-center gap-2">
              {discountNum > 0 && (
                <span className="text-xs text-ink line-through font-mono">{fmtEUR(itemsTotal)}</span>
              )}
              <span className="text-lg font-black text-seeker-dark font-mono">{fmtEUR(finalPrice)}</span>
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          <button onClick={onClose} className="btn-ghost flex-1 py-2.5 text-sm">Annuleren</button>
          <button onClick={handleCreate} disabled={busy} className="btn-primary flex-1 py-2.5 text-sm">
            {busy ? 'Bezig...' : 'Box aanmaken'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
