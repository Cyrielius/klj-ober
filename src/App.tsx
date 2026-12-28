import { useState, useEffect, useCallback } from 'react';
import { ToastProvider } from './components/Toast';
import { ThemeProvider } from './lib/theme';
import { StartScreen } from './screens/StartScreen';
import { HostEntry } from './screens/HostEntry';
import { HostDashboard } from './screens/HostDashboard';
import { WaiterEntry } from './screens/WaiterEntry';
import { WaiterDashboard } from './screens/WaiterDashboard';
import { KitchenEntry } from './screens/KitchenEntry';
import type { Station } from './lib/types';
import { KitchenScreen } from './screens/KitchenScreen';
import { getSessionByCode, joinSession, syncPendingOrders } from './lib/db';
import { loadPending } from './lib/offline';
import { supabase } from './lib/supabase';
import { unlockAudio, isAudioUnlocked } from './lib/utils';
import type { Session } from './lib/types';

type Role = 'start' | 'host' | 'waiter' | 'kitchen';
type ConnStatus = 'online' | 'sync' | 'offline';

interface HostState { session: Session }
interface WaiterState { session: Session; name: string }
interface KitchenState { session: Session; name: string; workerSessionId: string; station: Station }

const LS_HOST = 'klj_active_host';
const LS_WAITER_NAME = 'klj_waiter_name';
const LS_WAITER_SESSION = 'klj_active_waiter';
const LS_KITCHEN_SESSION = 'klj_active_kitchen';

/**
 * Op een gsm is er enkel de ober-flow. Het keukenscherm (drank/eten) is voor
 * computer of tablet: daar is het scherm breed genoeg voor lijst + detail.
 */
const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;

function App() {
  const [role, setRole] = useState<Role>('start');
  const [host, setHost] = useState<HostState | null>(null);
  const [waiter, setWaiter] = useState<WaiterState | null>(null);
  const [kitchen, setKitchen] = useState<KitchenState | null>(null);
  const [conn, setConn] = useState<ConnStatus>('online');

  // Audio ontgrendeld houden: listeners blijven actief zolang audio niet draait, zodat
  // na schermvergrendeling of tabwissel de volgende tik het geluid meteen weer activeert.
  useEffect(() => {
    const events = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
    function unlock() {
      if (!isAudioUnlocked()) unlockAudio();
    }
    events.forEach((e) => window.addEventListener(e, unlock, { passive: true }));
    const onVisible = () => { if (document.visibilityState === 'visible') unlockAudio(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      events.forEach((e) => window.removeEventListener(e, unlock));
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // History guard: keep the user on the site. Push a marker state on mount and
  // re-push it on popstate so the browser back button cannot navigate away from
  // the app (sessions auto-resume from localStorage on any reload anyway).
  useEffect(() => {
    history.pushState({ kljGuard: true }, '');
    const onPop = () => { history.pushState({ kljGuard: true }, ''); };
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('popstate', onPop); };
  }, []);

  // Auto-route naar ober-aanmelding wanneer een ?code= parameter aanwezig is (via QR).
  useEffect(() => {
    try {
      const c = new URLSearchParams(window.location.search).get('code');
      if (c && role === 'start' && !host && !waiter) {
        const roleParam = new URLSearchParams(window.location.search).get('role');
        // Een keuken-QR op een gsm opent de ober-aanmelding met dezelfde sessiecode.
        setRole(roleParam === 'kitchen' && !isPhone() ? 'kitchen' : 'waiter');
      }
    } catch { /* niets opgeslagen of niet bereikbaar */ }
    // eslint-disable-next-line
  }, []);

  // Connectivity tracking + offline sync
  useEffect(() => {
    let checking = false;
    const runSync = async () => {
      if (!navigator.onLine) { setConn('offline'); return; }
      if (checking) return;
      checking = true;
      setConn('sync');
      try {
        // navigator.onLine only describes the local network interface; probe the
        // actual Supabase API so a Wi-Fi connection without internet is not green.
        const { error } = await supabase.from('klj_sessions').select('id').limit(1);
        if (error) throw error;
        const synced = await syncPendingOrders();
        if (synced > 0) window.dispatchEvent(new Event('klj-orders-synced'));
        setConn(loadPending().length > 0 ? 'sync' : 'online');
      } catch {
        setConn('offline');
      } finally {
        checking = false;
      }
    };
    const update = () => {
      if (navigator.onLine) {
        setConn((c) => (c === 'offline' ? 'sync' : 'online'));
        void runSync();
      } else {
        setConn('offline');
      }
    };
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    const t = setInterval(() => { void runSync(); }, 15000);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); clearInterval(t); };
  }, []);

  // Veiligheidsnet: geraakt dit toestel (bv. door een kleine schermbreedte) toch in de
  // keukenrol, dan gaat het naar de ober-aanmelding. De keuken is enkel voor computer/tablet.
  useEffect(() => {
    if (role === 'kitchen' && isPhone()) setRole('waiter');
  }, [role]);

  // Auto-resume: silently restore host, waiter, or kitchen sessions on boot/refresh.
  // Als er een ?code= QR-parameter in de URL staat voor een andere sessie of rol, gaat die vóór.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const qrCode = params.get('code')?.replace(/\D/g, '').slice(0, 6) || null;
    const qrRole = params.get('role');
    const qrStation = params.get('station');

    (async () => {
      try {
        const rawHost = localStorage.getItem(LS_HOST);
        if (rawHost && !qrCode) {
          // Enkel dit toestel is lid van de sessie, dus dit lukt zonder PIN.
          const parsed = JSON.parse(rawHost) as { code: string };
          const s = await getSessionByCode(parsed.code);
          if (!cancelled && s) {
            setHost({ session: s });
            setRole('host');
            return;
          }
        }
      } catch { /* niets opgeslagen of niet bereikbaar */ }
      try {
        const rawWaiter = localStorage.getItem(LS_WAITER_SESSION);
        if (rawWaiter) {
          const parsed = JSON.parse(rawWaiter) as { code: string; name: string };
          if (!qrCode || (parsed.code === qrCode && qrRole !== 'kitchen')) {
            let s = await getSessionByCode(parsed.code).catch(() => null);
            if (!s) s = (await joinSession(parsed.code, '', 'waiter', parsed.name)).session ?? null;
            if (!cancelled && s) {
              setWaiter({ session: s, name: parsed.name });
              setRole('waiter');
              return;
            }
          }
        }
      } catch { /* niets opgeslagen of niet bereikbaar */ }
      try {
        // Op een gsm bestaat het keukenscherm niet: een oud keuken-sessieniveau wordt daar niet hervat.
        const rawKitchen = isPhone() ? null : localStorage.getItem(LS_KITCHEN_SESSION);
        if (rawKitchen) {
          const parsed = JSON.parse(rawKitchen) as { code: string; name: string; workerSessionId: string; station?: Station };
          const sameQr = !qrCode || (parsed.code === qrCode && qrRole === 'kitchen' && (!qrStation || qrStation === (parsed.station ?? 'drink')));
          if (sameQr) {
            // Ongeldige/verouderde workerSessionId (geen UUID) vervangen door geldige
            const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
            let workerSessionId = parsed.workerSessionId;
            if (!uuidRe.test(workerSessionId)) {
              workerSessionId = crypto.randomUUID();
              localStorage.setItem(LS_KITCHEN_SESSION, JSON.stringify({ code: parsed.code, name: parsed.name, workerSessionId, station: parsed.station ?? 'drink' }));
            }
            let s = await getSessionByCode(parsed.code).catch(() => null);
            if (!s) s = (await joinSession(parsed.code, '', 'kitchen', parsed.name)).session ?? null;
            if (!cancelled && s) {
              setKitchen({ session: s, name: parsed.name, workerSessionId, station: parsed.station ?? 'drink' });
              setRole('kitchen');
              return;
            }
          }
        }
      } catch { /* niets opgeslagen of niet bereikbaar */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const startHost = useCallback((s: Session) => {
    localStorage.setItem(LS_HOST, JSON.stringify({ id: s.id, code: s.code }));
    setHost({ session: s });
    setRole('host');
  }, []);

  const startWaiter = useCallback((s: Session, name: string) => {
    localStorage.setItem(LS_WAITER_NAME, name);
    localStorage.setItem(LS_WAITER_SESSION, JSON.stringify({ code: s.code, name }));
    setWaiter({ session: s, name });
    setRole('waiter');
  }, []);

  const startKitchen = useCallback((s: Session, name: string, station: Station) => {
    const workerSessionId = crypto.randomUUID();
    localStorage.setItem(LS_KITCHEN_SESSION, JSON.stringify({ code: s.code, name, workerSessionId, station }));
    setKitchen({ session: s, name, workerSessionId, station });
    setRole('kitchen');
  }, []);

  const leaveHost = useCallback(() => {
    localStorage.removeItem(LS_HOST);
    setHost(null);
    setRole('start');
  }, []);

  const leaveWaiter = useCallback(() => {
    localStorage.removeItem(LS_WAITER_SESSION);
    setWaiter(null);
    setRole('start');
  }, []);

  const leaveKitchen = useCallback(() => {
    localStorage.removeItem(LS_KITCHEN_SESSION);
    setKitchen(null);
    setRole('start');
  }, []);

  return (
    <ThemeProvider>
      <ToastProvider>
        <div className="min-h-screen">
        {role === 'start' && <StartScreen onHost={() => setRole('host')} onWaiter={() => setRole('waiter')} onKitchen={() => setRole('kitchen')} />}
        {role === 'host' && !host && <HostEntry onBack={() => setRole('start')} onHostSession={startHost} />}
        {role === 'host' && host && <HostDashboard session={host.session} onLeave={leaveHost} connStatus={conn} />}
        {role === 'waiter' && !waiter && <WaiterEntry onBack={() => setRole('start')} onJoin={startWaiter} savedName={localStorage.getItem(LS_WAITER_NAME) || undefined} />}
        {role === 'waiter' && waiter && <WaiterDashboard session={waiter.session} waiterName={waiter.name} onLeave={leaveWaiter} connStatus={conn} />}
        {role === 'kitchen' && !kitchen && <KitchenEntry onBack={() => setRole('start')} onJoin={startKitchen} />}
        {role === 'kitchen' && kitchen && <KitchenScreen session={kitchen.session} workerName={kitchen.name} workerSessionId={kitchen.workerSessionId} station={kitchen.station} onLeave={leaveKitchen} connStatus={conn} />}
        </div>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
