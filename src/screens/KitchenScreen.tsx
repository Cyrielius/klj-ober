import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { LogOut, Clock, CircleCheck as CheckCircle2, Bell, Flame, RotateCcw, User, Inbox, Wine, Printer, Timer, Plus, Minus } from 'lucide-react';
import type { Session, Order, KitchenSession, KitchenWorker, Product, OrderItem, Station } from '../lib/types';
import { fetchOrders, updateOrderStatus, fetchKitchenSessions, fetchKitchenWorkers, upsertKitchenSession, heartbeatKitchenSession, claimOrder, releaseClaim, removeKitchenSession, cleanupStaleClaims, requestPrint, fetchProducts, createOrder, assignOrderItems, updateGroupStatus, setItemTimer } from '../lib/db';
import { fmtTime, waitMinutesFrozen, statusLabel, prevStatus, computeAssignments, stationLabel, fmtCountdown, timerRemaining, worksIn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { Countdown, useNow } from '../components/Countdown';
import { useToast } from '../components/Toast';
import { useRealtime } from '../lib/useRealtime';
import { AlertControls, AudioBlockedBanner } from '../components/AlertControls';
import { alertSound, alertNotify, type AlertScreen } from '../lib/alerts';
import { useLiveSession } from '../lib/useLiveSession';
import { BarOrderModal } from '../components/BarOrderModal';
import { ThemeToggle } from '../components/ThemeControls';
import { StatusDot } from '../components/ui';

type ConnStatus = 'online' | 'sync' | 'offline';

interface Props {
  session: Session;
  workerName: string;
  workerSessionId: string;
  /** Welke keuken dit scherm is: drank of eten. */
  station: Station;
  onLeave: () => void;
  connStatus: ConnStatus;
}

export function KitchenScreen({ session: initialSession, workerName, workerSessionId, station, onLeave, connStatus }: Props) {
  const [session] = useLiveSession(initialSession);
  const { push } = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [workers, setWorkers] = useState<KitchenSession[]>([]);
  const [kitchenWorkers, setKitchenWorkers] = useState<KitchenWorker[]>([]);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const [exitConfirm, setExitConfirm] = useState(false);
  const [showBarOrder, setShowBarOrder] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [autoAssign, setAutoAssign] = useState(true);
  const [readyCooldown, setReadyCooldown] = useState(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const enterPressRef = useRef<number>(0);

  // Refs met de allernieuwste state, zodat async functies en event handlers nooit met
  // verouderde (stale) orders / werkers werken.
  const ordersRef = useRef<Order[]>([]);
  const workersRef = useRef<KitchenSession[]>([]);
  const kitchenWorkersRef = useRef<KitchenWorker[]>([]);
  const openOrderIdRef = useRef<string | null>(null);
  const advancingRef = useRef(false);        // voorkomt dubbele "open volgende bestelling"
  const pausedAutoOpenRef = useRef(false);   // voorkomt direct heropenen na klikken op "Sluiten"
  const viewingCompletedRef = useRef(false); // true als gebruiker bewust een afgeronde order bekijkt
  const assignKeyRef = useRef<string>('');   // onthoudt voor welke order+werkers we al verdeeld hebben
  const refreshSeqRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);

  const alertScreen: AlertScreen = station === 'food' ? 'kitchen-food' : 'kitchen-drink';
  const loadedOnceRef = useRef(false);

  ordersRef.current = orders;
  workersRef.current = workers;
  kitchenWorkersRef.current = kitchenWorkers;
  openOrderIdRef.current = openOrderId;

  const refresh = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    try {
      const [os, ws, kw] = await Promise.all([fetchOrders(session.id), fetchKitchenSessions(session.id), fetchKitchenWorkers(session.id)]);
      // Een oudere response mag een nieuwere nooit overschrijven
      if (seq !== refreshSeqRef.current) return;
      // Elke keuken ziet enkel zijn eigen deel van de bestellingen
      const mine = os.filter((o) => (o.station ?? 'drink') === station);
      // Eerste keer laden: bestaande bestellingen zijn niet 'nieuw' (ook niet als er nog geen waren)
      if (!loadedOnceRef.current) {
        seenIdsRef.current = new Set(mine.map((o) => o.id));
        loadedOnceRef.current = true;
      }
      setOrders(mine);
      setWorkers(ws);
      setKitchenWorkers(kw);
    } catch { /* ignore */ }
  }, [session.id, station]);

  // Realtime stuurt een event bij élke heartbeat (elke 5s per medewerker). Bundel die tot 1 refresh.
  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current != null) return;
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refresh();
    }, 250);
  }, [refresh]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { refresh(); }, [session.id]);
  useEffect(() => () => { if (refreshTimerRef.current != null) window.clearTimeout(refreshTimerRef.current); }, []);

  useEffect(() => {
    fetchProducts(session.id).then(setProducts).catch(() => {});
  }, [session.id]);

  useRealtime(session.id, scheduleRefresh, () => {}, undefined);

  // Presence: upsert + heartbeat
  useEffect(() => {
    upsertKitchenSession(session.id, workerSessionId, workerName).catch(() => {});
    const hb = window.setInterval(() => heartbeatKitchenSession(workerSessionId).catch(() => {}), 5000);
    const cleanup = window.setInterval(() => cleanupStaleClaims().catch(() => {}), 8000);
    // Het echte sessietoken van deze gebruiker (nodig voor de RLS-policies), niet de anon key.
    let accessToken = '';
    void supabase.auth.getSession().then(({ data }) => { accessToken = data.session?.access_token ?? ''; }).catch(() => {});
    const onUnload = () => {
      // Bij sluiten meteen onze heartbeat oud maken, zodat collega's onze claim snel mogen overnemen.
      if (!accessToken) return;
      try {
        void fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/klj_kitchen_sessions?worker_session_id=eq.${workerSessionId}`, {
          method: 'PATCH',
          keepalive: true,
          headers: {
            apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ last_heartbeat_at: new Date(Date.now() - 60000).toISOString() }),
        });
      } catch { /* ignore */ }
    };
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.clearInterval(hb);
      window.clearInterval(cleanup);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
    };
    // eslint-disable-next-line
  }, []);

  // Nieuwe bestelling: geluid + melding (ook voor de allereerste bestelling van de avond)
  useEffect(() => {
    if (!loadedOnceRef.current) return;
    const newPending = orders.filter((o) => o.status === 'pending' && !seenIdsRef.current.has(o.id));
    if (newPending.length > 0) {
      pausedAutoOpenRef.current = false;
      const first = newPending[0];
      push(`Nieuwe bestelling #${first.num}`, 'success');
      // De eten-keuken heeft een eigen geluid, zodat je meteen hoort dat er iets voor eten is
      if (station === 'food') {
        alertSound(alertScreen, session.food_sound_type ?? 'chime', session.food_sound_type === 'custom' ? session.food_sound_url : null);
      } else {
        alertSound(alertScreen, session.sound_type, session.sound_url);
      }
      alertNotify(
        alertScreen,
        `Nieuwe bestelling #${first.num}`,
        newPending.length > 1 ? `${newPending.length} nieuwe bestellingen binnengekomen` : `Tafel ${first.table_name} — ${first.waiter}`,
        'klj-kitchen-order',
      );
    }
    seenIdsRef.current = new Set(orders.map((o) => o.id));
    // eslint-disable-next-line
  }, [orders]);

  // Timers (eten-keuken): lopende timers tikken elke seconde, afgelopen timers blijven alarmeren tot ze bevestigd zijn.
  const now = useNow(station === 'food' ? 1000 : 60000);
  const ringing = useMemo(() => orders.flatMap((o) =>
    o.status !== 'pending' ? [] :
      o.items.map((it, i) => ({ o, it, i })).filter((x) => {
        const r = timerRemaining(x.it, now);
        return r !== null && r <= 0;
      })), [orders, now]);
  const alertedTimersRef = useRef<Set<string>>(new Set());
  const lastRingRef = useRef(0);
  useEffect(() => {
    if (ringing.length === 0) return;
    const fresh = ringing.filter((r) => !alertedTimersRef.current.has(`${r.o.id}-${r.i}-${r.it.timer_ends_at}`));
    if (fresh.length > 0) {
      fresh.forEach((r) => alertedTimersRef.current.add(`${r.o.id}-${r.i}-${r.it.timer_ends_at}`));
      push(`Timer klaar: ${fresh[0].it.qty}× ${fresh[0].it.name} (#${fresh[0].o.num})`, 'success');
      alertNotify(alertScreen, 'Timer klaar', `${fresh[0].it.qty}× ${fresh[0].it.name} — bestelling #${fresh[0].o.num}`, 'klj-kitchen-timer');
    }
    if (Date.now() - lastRingRef.current > 4000) {
      lastRingRef.current = Date.now();
      // Eigen timer-geluid (apart van het geluid bij een nieuwe bestelling)
      alertSound(alertScreen, session.timer_sound_type ?? 'alert', session.timer_sound_type === 'custom' ? session.timer_sound_url : null);
    }
    // eslint-disable-next-line
  }, [ringing]);
  const ringingOrderIds = useMemo(() => new Set(ringing.map((r) => r.o.id)), [ringing]);

  const pending = useMemo(() =>
    orders.filter((o) => o.status === 'pending').sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [orders]);

  const completed = useMemo(() =>
    orders.filter((o) => o.status === 'completed').sort((a, b) =>
      (b.picked_up_at || b.updated_at).localeCompare(a.picked_up_at || a.updated_at)),
    [orders]);

  const openOrder = useMemo(() => orders.find((o) => o.id === openOrderId) ?? null, [orders, openOrderId]);
  const openOrderRef = useRef<Order | null>(null);
  openOrderRef.current = openOrder;

  const workingWorkers = useMemo(() => kitchenWorkers.filter((w) => worksIn(w, station)), [kitchenWorkers, station]);
  const workersKey = workingWorkers.map((w) => w.name).sort().join('|');

  // Is deze bestelling op dit moment door een ándere, actieve keukenmedewerker geclaimd?
  function isClaimedByOther(o: Order): boolean {
    if (!o.kitchen_claimed_session_id || o.kitchen_claimed_session_id === workerSessionId) return false;
    const other = workersRef.current.find((w) => w.worker_session_id === o.kitchen_claimed_session_id);
    const age = other ? Date.now() - new Date(other.last_heartbeat_at).getTime() : Infinity;
    return age < 15000;
  }

  // Auto-advance (FIX: stond vast na "Klaar")
  //  1) Staat er een bestelling open die niet meer 'pending' is (zelf afgerond, door ober overgeslagen,
  //     door een ander afgerond)? -> sluiten (tenzij bewust een afgeronde bestelling bekeken wordt).
  //  2) Staat er niets open? -> open de oudste bestelling die NIET door een ander geclaimd is.
  useEffect(() => {
    if (openOrderId) {
      const cur = orders.find((o) => o.id === openOrderId);
      if (!cur || (!viewingCompletedRef.current && cur.status !== 'pending')) {
        viewingCompletedRef.current = false;
        setOpenOrderId(null);
      }
      return;
    }
    if (pausedAutoOpenRef.current || advancingRef.current) return;
    const next = pending.find((o) => !isClaimedByOther(o));
    if (!next) return;
    advancingRef.current = true;
    handleOpen(next).finally(() => { advancingRef.current = false; });
    // eslint-disable-next-line
  }, [orders, workers, openOrderId]);

  async function handleOpen(o: Order, userClicked = false) {
    // Altijd tegen de nieuwste data controleren
    const fresh = ordersRef.current.find((x) => x.id === o.id) ?? o;
    if (fresh.status !== 'pending') {
      if (userClicked) {
        viewingCompletedRef.current = true;
        pausedAutoOpenRef.current = false;
        setOpenOrderId(fresh.id);
      }
      return;
    }
    viewingCompletedRef.current = false;
    pausedAutoOpenRef.current = false;
    if (fresh.kitchen_claimed_session_id === workerSessionId) {
      setOpenOrderId(fresh.id);
      return;
    }
    let force = false;
    if (isClaimedByOther(fresh)) {
      if (!userClicked) return;
      if (!confirm(`${fresh.kitchen_claimed_by || 'Een collega'} is bezig met #${fresh.num}. Overnemen?`)) return;
      force = true;
    }
    try {
      const res = await claimOrder(session.id, fresh.id, workerSessionId, workerName, force);
      if (res.ok) {
        setOpenOrderId(fresh.id);
        void refresh();
      } else {
        // Lokale data liep achter (bestelling al afgerond/geclaimd): even later opnieuw synchroniseren
        window.setTimeout(() => { void refresh(); }, 1000);
      }
    } catch { /* ignore */ }
  }

  // Taken automatisch verdelen — voor de open bestelling, zodra er (nieuwe) werkers zijn of een nieuwe bestelling opent.
  useEffect(() => {
    if (!autoAssign || !openOrder || openOrder.status !== 'pending' || !workersKey) return;
    const key = `${openOrder.id}|${workersKey}|${openOrder.items.length}`;
    if (assignKeyRef.current === key) return;
    const names = workingWorkers.map((w) => w.name);
    const needsWork = openOrder.items.some((it) => !it.assigned_to || !names.includes(it.assigned_to));
    assignKeyRef.current = key;
    if (needsWork) void doAutoAssign(openOrder.id, false);
    // eslint-disable-next-line
  }, [autoAssign, openOrder?.id, openOrder?.items.length, workersKey]);

  // Double-enter ready with 5s cooldown
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Enter' || !openOrderRef.current) return;
      const now = Date.now();
      if (now - enterPressRef.current < 800) {
        // Double enter
        if (!readyCooldown && openOrderRef.current.status === 'pending') {
          handleConfirmReady();
          enterPressRef.current = 0;
        }
      } else {
        enterPressRef.current = now;
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line
  }, [readyCooldown]);

  async function handleConfirmReady() {
    const order = openOrderRef.current;
    if (!order || order.status !== 'pending') return;
    setReadyCooldown(true);
    setTimeout(() => setReadyCooldown(false), 5000);
    try {
      await updateOrderStatus(order.id, 'completed', undefined, session.id);
    } catch {
      push('Afronden mislukt, probeer opnieuw', 'error');
      setReadyCooldown(false);
      return;
    }
    // FIX: lokaal meteen op 'completed' zetten. Voorheen bleef de afgeronde bestelling nog even
    // 'pending' in de lokale lijst, werd die opnieuw geopend (en geclaimd) en bleef het scherm hangen.
    const now = new Date().toISOString();
    setOrders((prev) => prev.map((o) => o.id === order.id
      ? { ...o, status: 'completed', completed_at: now, picked_up_at: now, kitchen_claimed_by: null, kitchen_claimed_session_id: null, kitchen_claimed_at: null }
      : o));
    pausedAutoOpenRef.current = false;
    viewingCompletedRef.current = false;
    setOpenOrderId(null); // -> auto-advance effect opent meteen de volgende bestelling
    // updateOrderStatus gaf de claim op deze order al vrij; geen losse releaseClaim() sturen want die kan de volgende claim wissen.
    push(`Bestelling #${order.num} afgerond`, 'success');
    void refresh();
  }

  function handleClickReady() {
    const order = openOrderRef.current;
    if (!order || order.status !== 'pending') return;
    if (readyCooldown) {
      push('Wacht 5 seconden — cooldown actief', 'info');
      return;
    }
    handleConfirmReady();
  }

  async function handleReprint(o: Order) {
    try {
      await requestPrint(session.id, o.id, o.num, workerName);
      push(`Bon #${o.num} opnieuw aangevraagd`, 'info');
    } catch (error) {
      push(`Bon #${o.num} niet aangevraagd: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
    }
  }

  async function handleRevert(o: Order) {
    const prev = prevStatus(o.status);
    if (prev === null) return;
    viewingCompletedRef.current = false;
    try {
      await updateOrderStatus(o.id, prev, undefined, session.id);
      push(`#${o.num} → ${statusLabel(prev)} (teruggezet)`, 'info');
      void refresh();
    } catch (error) {
      push(`Terugzetten van bestelling #${o.num} mislukt: ${error instanceof Error ? error.message : 'controleer de verbinding'}`, 'error');
      void refresh();
    }
  }

  async function handleExit() {
    setExitConfirm(false);
    await removeKitchenSession(workerSessionId);
    onLeave();
  }

  /**
   * Verdeel de regels van een bestelling over de werkende medewerkers.
   * Eén berekening + één database-write (zie assignOrderItems), en meteen lokaal zichtbaar.
   * Geeft true terug als er iets gewijzigd is.
   */
  async function doAutoAssign(orderId: string, force: boolean): Promise<boolean> {
    const names = kitchenWorkersRef.current.filter((w) => worksIn(w, station)).map((w) => w.name);
    if (names.length === 0) return false;
    const order = ordersRef.current.find((o) => o.id === orderId);
    if (!order) return false;
    const others = ordersRef.current.filter((o) => o.status === 'pending' && o.id !== orderId);
    const plan = computeAssignments(order, names, others, force);
    if (Object.keys(plan).length === 0) return false;
    // Optimistisch lokaal tonen
    setOrders((prev) => prev.map((o) => o.id !== orderId ? o : {
      ...o,
      items: o.items.map((it, i) => (i in plan ? { ...it, assigned_to: plan[i] } : it)),
    }));
    try {
      await assignOrderItems(orderId, plan);
    } catch {
      push('Taken verdelen mislukt', 'error');
      void refresh();
      return false;
    }
    return true;
  }

  async function handleManualAssign() {
    const order = openOrderRef.current;
    if (!order) return;
    const changed = await doAutoAssign(order.id, true);
    if (changed) push('Taken verdeeld', 'success');
    void refresh();
  }

  async function handleItemAssign(itemIndex: number, workerName: string | null) {
    const order = openOrderRef.current;
    if (!order) return;
    setOrders((prev) => prev.map((o) => o.id !== order.id ? o : {
      ...o,
      items: o.items.map((it, i) => (i === itemIndex ? { ...it, assigned_to: workerName } : it)),
    }));
    try {
      await assignOrderItems(order.id, { [itemIndex]: workerName });
    } catch {
      push('Toewijzen mislukt', 'error');
    }
    void refresh();
  }

  async function handleTimerChange(itemIndex: number, patch: { timer_ends_at: string | null; timer_done: boolean }) {
    const order = openOrderRef.current;
    if (!order) return;
    setOrders((prev) => prev.map((o) => o.id !== order.id ? o : {
      ...o,
      items: o.items.map((it, i) => (i === itemIndex ? { ...it, ...patch } : it)),
    }));
    try {
      await setItemTimer(order.id, itemIndex, patch);
    } catch {
      push('Timer opslaan mislukt', 'error');
    }
    void refresh();
  }

  async function handleBarOrderSubmit(items: OrderItem[], note?: string, clientOrderId?: string) {
    const order = await createOrder(session.id, 'Bar', workerName, items, session.vakje_value, note, clientOrderId, true);
    if (String(order.id).startsWith('local-')) {
      push('Bar bestelling offline opgeslagen — wordt later verzonden', 'info');
      return;
    }
    // Bar-bestelling is meteen klaar: afronden
    await updateGroupStatus(order.group_id ?? order.id, 'completed', session.id);
    push(`Bar bestelling #${order.num} toegevoegd`, 'success');
    refresh();
  }

  const criticalThreshold = session.timer_critical ?? 15;

  return (
    <div className="min-h-full flex flex-col h-screen overflow-hidden">
      {/* Header */}
      <header className="bg-paper border-b border-wash px-3 py-2 flex items-center gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-1.5">
          <Flame size={16} className="text-flag-dark" />
          <h1 className="font-bold text-sm text-ink">Keuken {stationLabel(station).toLowerCase()} · {workerName}</h1>
        </div>
        <p className="text-ink text-xs truncate hidden sm:block">{session.event_name} · <span className="font-mono">{session.code}</span></p>

        <div className="ml-auto flex items-center gap-1.5 flex-wrap">
          <StatusDot status={connStatus} />
          <ThemeToggle compact />
          <AlertControls screen={alertScreen} sessionId={session.id} role="kitchen" name={workerName} station={station} onMessage={(t) => push(t, 'info')} />

          {/* Auto-assign toggle */}
          <button
            onClick={() => setAutoAssign((v) => !v)}
            className={`px-2.5 py-1.5 rounded-md text-[10px] font-semibold transition flex items-center gap-1 ${
              autoAssign ? 'bg-sky-600 text-ink' : 'bg-wash text-ink hover:text-ink'
            }`}
            title="Automatisch taken verdelen"
          >
            Auto {autoAssign ? 'AAN' : 'UIT'}
          </button>

          {pending.length > 0 && <span className="badge bg-emerald-500/15 text-seeker-dark"><Bell size={10} /> {pending.length}</span>}

          {station === 'drink' && (
            <button onClick={() => setShowBarOrder(true)} className="btn-primary px-2.5 py-1.5 text-xs flex items-center gap-1.5">
              <Wine size={14} /> Bar
            </button>
          )}
          <button onClick={() => setExitConfirm(true)} className="btn-ghost px-2.5 py-1.5 text-danger-dark flex items-center gap-1.5 text-xs">
            <LogOut size={14} /> Sluiten
          </button>
        </div>
      </header>

      <AudioBlockedBanner screen={alertScreen} />

      {session.closed_at && (
        <div className="bg-red-500/15 border-b border-red-500/30 text-danger-dark text-xs px-3 py-1.5 text-center shrink-0">
          Evenement afgesloten — er komen geen nieuwe bestellingen meer binnen. Werk de openstaande bestellingen af.
        </div>
      )}

      {/* 20/80 layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left 20% — order list */}
        <div className="w-[20%] min-w-[200px] max-w-[320px] border-r border-wash overflow-y-auto bg-paper">
          <div className="p-2">
            <h2 className="section-title mb-2 px-1">Te maken ({pending.length})</h2>
            <div className="flex flex-col gap-1.5">
              {pending.map((o) => {
                const min = waitMinutesFrozen(o);
                const isUrgent = min >= criticalThreshold;
                const isOpen = o.id === openOrderId;
                const isRinging = ringingOrderIds.has(o.id);
                const nextTimer = o.items
                  .filter((it) => it.timer_ends_at && !it.timer_done)
                  .map((it) => it.timer_ends_at as string)
                  .sort()[0];
                const queueIdx = openOrderId ? pending.findIndex((p) => p.id === o.id) - pending.findIndex((p) => p.id === openOrderId) : 0;
                return (
                  <button
                    key={o.id}
                    onClick={() => handleOpen(o, true)}
                    className={`card border p-2.5 text-left transition relative ${
                      isRinging ? 'border-red-500 bg-red-500/10 animate-urgent' :
                      isOpen ? 'border-sky-500/60 bg-sky-500/[0.06]' :
                      isUrgent ? 'border-red-500/50 bg-red-500/[0.04] animate-urgent' :
                      min >= 8 ? 'border-amber-500/30' :
                      min >= 5 ? 'border-yellow-500/20' :
                      'border-wash'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-bold text-ink font-mono">#{o.num}</span>
                      <span className={`text-[10px] flex items-center gap-0.5 ${isUrgent ? 'text-danger-dark' : min >= 8 ? 'text-flag-dark' : 'text-ink'}`}>
                        <Clock size={10} />{min}m
                      </span>
                    </div>
                    <p className="text-[10px] text-ink">Tafel {o.table_name} · {o.waiter}</p>
                    <p className="text-[10px] text-ink mt-0.5">{o.items.reduce((s, i) => s + i.qty, 0)} items</p>
                    {nextTimer && <div className="mt-1"><Countdown endsAt={nextTimer} className="text-xs" /></div>}
                    {queueIdx > 0 && !isOpen && (
                      <span className="absolute top-1 right-1 bg-amber-600 text-ink rounded-full px-1.5 py-0.5 text-[9px] font-bold">+{queueIdx}</span>
                    )}
                    {o.kitchen_claimed_by && o.kitchen_claimed_session_id !== workerSessionId && (
                      <span className="badge bg-wash text-ink text-[9px] mt-1 inline-flex"><User size={8} /> {o.kitchen_claimed_by}</span>
                    )}
                  </button>
                );
              })}
              {pending.length === 0 && (
                <div className="text-center text-ink py-8">
                  <Inbox size={24} className="mx-auto mb-1 opacity-50" />
                  <p className="text-[10px]">Geen bestellingen</p>
                </div>
              )}
            </div>
          </div>

          {/* Completed (compact) */}
          {completed.length > 0 && (
            <div className="p-2 border-t border-wash">
              <h2 className="section-title mb-2 px-1 text-ink">Afgerond ({completed.length})</h2>
              <div className="flex flex-col gap-1">
                {completed.slice(0, 15).map((o) => (
                  <button
                    key={o.id}
                    onClick={() => handleOpen(o, true)}
                    className={`flex items-center justify-between text-[10px] text-ink px-1.5 py-1 rounded hover:bg-wash transition text-left w-full ${o.id === openOrderId ? 'bg-sky-500/10 font-bold' : ''}`}
                  >
                    <span className="font-mono">#{o.num}</span>
                    <span>{o.table_name}</span>
                    <span>{fmtTime(o.picked_up_at || o.updated_at)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right 80% — order detail */}
        <div className="flex-1 overflow-y-auto bg-paper">
          {openOrder ? (
            <KitchenDetailPanel
              order={openOrder}
              workerSessionId={workerSessionId}
              workers={workingWorkers}
              station={station}
              onTimerChange={handleTimerChange}
              readyCooldown={readyCooldown}
              onClose={async () => { pausedAutoOpenRef.current = true; viewingCompletedRef.current = false; await releaseClaim(workerSessionId); setOpenOrderId(null); refresh(); }}
              onReady={handleClickReady}
              onReprint={() => handleReprint(openOrder)}
              onRevert={() => handleRevert(openOrder)}
              onManualAssign={handleManualAssign}
              onItemAssign={handleItemAssign}
            />
          ) : (
            <div className="h-full flex items-center justify-center text-ink">
              <div className="text-center">
                <Inbox size={48} className="mx-auto mb-3 opacity-30" />
                <p className="text-sm">Geen bestelling open</p>
                <p className="text-xs mt-1">Bestellingen openen automatisch van oud naar nieuw</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bar order modal */}
      {showBarOrder && (
        <BarOrderModal
          products={products}
          vakjeValue={session.vakje_value}
          workerName={workerName}
          onClose={() => setShowBarOrder(false)}
          onSubmit={handleBarOrderSubmit}
        />
      )}

      {/* Exit confirm */}
      {exitConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="card w-full max-w-md p-6 animate-pop">
            <h3 className="text-lg font-bold text-ink mb-2">Keuken verlaten?</h3>
            <p className="text-ink text-sm mb-6">Je claim wordt vrijgegeven en je wordt uitgelogd.</p>
            <div className="flex gap-2">
              <button onClick={() => setExitConfirm(false)} className="btn-ghost flex-1 py-3 text-sm">Annuleren</button>
              <button onClick={handleExit} className="btn-danger flex-1 py-3 text-sm">Verlaten</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Timer per bestelregel (eten-keuken) ----

function ItemTimerControl({ item, onChange }: {
  item: OrderItem;
  onChange: (patch: { timer_ends_at: string | null; timer_done: boolean }) => void;
}) {
  const now = useNow();
  const [secs, setSecs] = useState(item.prep_seconds ?? 120);
  const remaining = timerRemaining(item, now);

  // Loopt de timer al? Tijd erbij of eraf (minstens 5 seconden blijven staan)
  function adjustRunning(deltaSec: number) {
    const end = item.timer_ends_at ? new Date(item.timer_ends_at).getTime() : Date.now();
    const next = Math.max(Date.now() + 5000, end + deltaSec * 1000);
    onChange({ timer_ends_at: new Date(next).toISOString(), timer_done: false });
  }
  // Afgelopen timer opnieuw laten lopen
  function restart(extraSec: number) {
    onChange({ timer_ends_at: new Date(Date.now() + extraSec * 1000).toISOString(), timer_done: false });
  }

  // Afgehandeld
  if (item.timer_done) {
    return (
      <div className="mt-3 flex items-center gap-3 flex-wrap">
        <span className="inline-flex items-center gap-1.5 text-seeker-dark font-bold"><CheckCircle2 size={18} /> Uit het toestel</span>
        <button onClick={() => onChange({ timer_ends_at: null, timer_done: false })} className="btn-ghost px-3 py-1.5 text-xs">Opnieuw</button>
      </div>
    );
  }

  // Niet gestart: tijd aanpassen en starten
  if (remaining === null) {
    return (
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <button onClick={() => setSecs((v) => Math.max(15, v - 60))} className="btn-ghost px-2.5 py-2.5 text-xs font-semibold" aria-label="1 minuut minder">−1m</button>
        <button onClick={() => setSecs((v) => Math.max(15, v - 15))} className="btn-ghost p-2.5" aria-label="15 seconden minder"><Minus size={16} /></button>
        <span className="font-mono text-2xl font-black text-ink w-20 text-center">{fmtCountdown(secs)}</span>
        <button onClick={() => setSecs((v) => v + 15)} className="btn-ghost p-2.5" aria-label="15 seconden meer"><Plus size={16} /></button>
        <button onClick={() => setSecs((v) => v + 60)} className="btn-ghost px-2.5 py-2.5 text-xs font-semibold" aria-label="1 minuut meer">+1m</button>
        <button
          onClick={() => onChange({ timer_ends_at: new Date(Date.now() + secs * 1000).toISOString(), timer_done: false })}
          className="btn-primary px-5 py-2.5 text-base font-semibold flex items-center gap-2 ml-1"
        >
          <Timer size={18} /> Start timer
        </button>
      </div>
    );
  }

  // Afgelopen: blijft alarmeren tot bevestigd; of nog wat extra tijd erbij
  if (remaining <= 0) {
    return (
      <div className="mt-3 flex flex-col gap-2">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-black text-2xl text-danger-dark animate-pulse flex items-center gap-2"><Timer size={22} /> KLAAR!</span>
          <button
            onClick={() => onChange({ timer_ends_at: item.timer_ends_at ?? null, timer_done: true })}
            className="btn-primary px-5 py-2.5 text-base font-semibold flex items-center gap-2"
          >
            <CheckCircle2 size={18} /> Uit het toestel
          </button>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-ink text-xs mr-1">Nog even:</span>
          {[30, 60, 120].map((extra) => (
            <button key={extra} onClick={() => restart(extra)} className="btn-ghost px-3 py-1.5 text-xs">+{extra < 60 ? `${extra} sec` : `${extra / 60} min`}</button>
          ))}
        </div>
      </div>
    );
  }

  // Loopt: tijd bijstellen kan ook tijdens het lopen
  return (
    <div className="mt-3 flex items-center gap-2 flex-wrap">
      <button onClick={() => adjustRunning(-15)} className="btn-ghost p-2.5" aria-label="15 seconden minder"><Minus size={16} /></button>
      <span className="font-mono text-4xl font-black text-flag-dark flex items-center gap-2"><Timer size={26} /> {fmtCountdown(remaining)}</span>
      <button onClick={() => adjustRunning(15)} className="btn-ghost p-2.5" aria-label="15 seconden meer"><Plus size={16} /></button>
      <button onClick={() => onChange({ timer_ends_at: null, timer_done: false })} className="btn-ghost px-3 py-1.5 text-xs ml-1">Stop</button>
    </div>
  );
}

// ---- Detail panel (right 80%) ----

function KitchenDetailPanel({ order, workerSessionId, workers, station, onTimerChange, readyCooldown, onClose, onReady, onReprint, onRevert, onManualAssign, onItemAssign }: {
  order: Order;
  workerSessionId: string;
  workers: KitchenWorker[];
  station: Station;
  onTimerChange: (itemIndex: number, patch: { timer_ends_at: string | null; timer_done: boolean }) => void;
  readyCooldown: boolean;
  onClose: () => void;
  onReady: () => void;
  onReprint: () => void;
  onRevert: () => void;
  onManualAssign: () => void;
  onItemAssign: (itemIndex: number, workerName: string | null) => void;
}) {
  const min = waitMinutesFrozen(order);
  const isPending = order.status === 'pending';

  return (
    <div className="flex flex-col h-full">
      {/* Detail header */}
      <div className="bg-white border-b border-wash px-4 py-3 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          <button onClick={onClose} className="btn-ghost px-2 py-1.5 text-xs"><RotateCcw size={14} /> Sluiten</button>
          <div className="flex items-baseline gap-3 min-w-0">
            <span className="text-3xl font-black text-ink font-mono">{order.table_name}</span>
            <span className="text-ink">·</span>
            <span className="text-xl font-bold text-ink font-mono">#{order.num}</span>
            <span className="text-ink text-sm hidden sm:inline">Ober: {order.waiter}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`flex items-center gap-1 text-sm font-bold ${min >= 10 ? 'text-danger-dark' : min >= 5 ? 'text-flag-dark' : 'text-ink'}`}>
            <Clock size={16} /> {min}m
          </span>
          {order.kitchen_claimed_by && order.kitchen_claimed_session_id === workerSessionId && (
            <span className="badge bg-sky-500/15 text-hider-dark text-xs"><User size={12} /> Bezig: jij</span>
          )}
          <button onClick={onReprint} className="btn-ghost p-1.5" title="Bon printen"><Printer size={16} /></button>
          {onRevert && order.status === 'completed' && (
            <button onClick={onRevert} className="btn-ghost p-1.5" title="Terug"><RotateCcw size={16} /></button>
          )}
        </div>
      </div>

      {/* Note */}
      {order.note && (
        <div className="mx-4 mt-4 px-4 py-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-flag-dark text-base font-semibold shrink-0">
          Opmerking: {order.note}
        </div>
      )}

      {/* Items */}
      <div className="flex-1 overflow-y-auto p-4">
        <div className="max-w-3xl mx-auto flex flex-col gap-2">
          {/* Manual assign button */}
          {isPending && workers.length > 0 && (
            <div className="flex items-center gap-2 mb-3">
              <button onClick={onManualAssign} className="btn-ghost px-3 py-2 text-sm flex items-center gap-1.5">
                <User size={16} /> Taken handmatig verdelen
              </button>
              <span className="text-ink text-sm">Werkt: {workers.map((w) => w.name).join(', ')}</span>
            </div>
          )}

          {order.items.map((it, i) => (
            <div key={`${order.id}-${i}`} className="card p-4">
              <div className="flex items-center gap-4">
                <span className="text-4xl font-black text-ink font-mono w-16 shrink-0">{it.qty}×</span>
                <div className="flex-1 min-w-0">
                  <span className="text-2xl font-bold text-ink">{it.name}</span>
                    {it.from_box && <span className="text-xs text-ink ml-2">uit {it.from_box}</span>}
                  {it.is_box && it.box_items && (
                    <div className="mt-2 flex flex-col gap-1 pl-2 border-l-2 border-amber-500/30">
                      {it.box_items.filter((bi) => (bi.station ?? 'drink') === station).map((bi, j) => (
                        <span key={j} className="text-sm text-flag-dark flex items-center gap-2">
                          <span className="bg-amber-500/15 rounded px-1.5 py-0.5 font-mono text-xs font-bold">{bi.qty}×</span>
                          {bi.emoji} {bi.name}
                        </span>
                      ))}
                    </div>
                  )}
                  {it.note && (
                    <div className="mt-2 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-flag-dark font-semibold text-sm">
                      &gt;&gt; {it.note}
                    </div>
                  )}
                  {it.assigned_to && isPending && (
                    <div className="mt-2 inline-flex items-center gap-1.5 bg-sky-500/15 text-hider-dark rounded-lg px-3 py-1.5 text-base font-bold">
                      <User size={16} /> {it.assigned_to}
                    </div>
                  )}
                  {it.info_only && (
                    <p className="mt-1 text-xs text-ink">Onderdeel van een box (prijs staat bij de andere keuken)</p>
                  )}
                  {station === 'food' && isPending && !it.info_only && !!it.prep_seconds && (
                    <ItemTimerControl item={it} onChange={(patch) => onTimerChange(i, patch)} />
                  )}
                </div>
                {/* Assignment — altijd aanpasbaar zolang de bestelling open is */}
                {isPending && workers.length > 0 && (
                  <div className="flex-none">
                    <select
                      className="input py-1.5 px-3 text-sm w-32"
                      value={it.assigned_to || ''}
                      onChange={(e) => onItemAssign(i, e.target.value || null)}
                    >
                      <option value="">—</option>
                      {it.assigned_to && !workers.some((w) => w.name === it.assigned_to) && (
                        <option value={it.assigned_to}>{it.assigned_to}</option>
                      )}
                      {workers.map((w) => (
                        <option key={w.id} value={w.name}>{w.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                {it.assigned_to && !isPending && (
                  <span className="badge bg-sky-500/15 text-hider-dark text-sm flex-none"><User size={12} /> {it.assigned_to}</span>
                )}
              </div>
            </div>
          ))}

          {order.items.length === 0 && <p className="text-center text-ink py-12">Geen items.</p>}
        </div>
      </div>

      {/* Footer — Ready button */}
      <div className="bg-white border-t border-wash px-4 py-3 shrink-0">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <p className="text-xs text-ink flex-1 hidden sm:block">
            Klik 1× op "Klaar" of druk 2× Enter · {readyCooldown ? 'Cooldown actief (5s)' : 'Klaar om af te ronden'}
          </p>
          {isPending ? (
            <button
              onClick={onReady}
              disabled={readyCooldown}
              className={`btn-primary px-8 py-3 text-base font-semibold flex items-center gap-2 ${readyCooldown ? 'opacity-50' : ''}`}
            >
              <CheckCircle2 size={20} /> {readyCooldown ? 'Wacht 5s...' : 'Klaar'}
            </button>
          ) : (
            <button disabled className="btn-sky px-8 py-3 text-base font-semibold opacity-60 flex items-center gap-2">
              <CheckCircle2 size={20} /> Afgerond
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
