import { useState } from 'react';
import { ArrowLeft, Loader2, Smartphone, Wifi } from 'lucide-react';
import { joinSession } from '../lib/db';
import { errorMessage, unlockAudio } from '../lib/utils';
import { ThemeToggle } from '../components/ThemeControls';
import type { Session } from '../lib/types';

interface Props {
  onBack: () => void;
  onJoin: (s: Session, waiterName: string) => void;
  savedName?: string;
}

export function WaiterEntry({ onBack, onJoin, savedName }: Props) {
  const initialCode = (() => {
    try {
      const p = new URLSearchParams(window.location.search).get('code');
      return p ? p.replace(/\D/g, '').slice(0, 6) : '';
    } catch { return ''; }
  })();
  const [name, setName] = useState(savedName || '');
  const [code, setCode] = useState(initialCode);
  const viaKitchenQr = (() => {
    try { return new URLSearchParams(window.location.search).get('role') === 'kitchen'; } catch { return false; }
  })();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function connect() {
    unlockAudio();
    if (!name.trim()) return setErr('Vul je naam in.');
    if (!code.trim()) return setErr('Vul de sessiecode in.');
    setBusy(true); setErr('');
    try {
      const result = await joinSession(code.trim(), '', 'waiter', name.trim());
      if (!result.session) return setErr(result.error || 'Sessie niet gevonden.');
      onJoin(result.session, name.trim());
    } catch (e: unknown) { setErr(errorMessage(e, 'Fout bij verbinden.')); }
    finally { setBusy(false); }
  }

  return (
    <div className="start-screen waiter-touch min-h-dvh px-4 py-5">
      <div className="relative z-10 mx-auto flex min-h-[calc(100dvh-2.5rem)] w-full max-w-md flex-col justify-center gap-4">
        <div className="flex items-center justify-between gap-2">
          <button onClick={onBack} className="btn-ghost px-3 py-2 text-sm"><ArrowLeft size={18} /> Terug</button>
          <ThemeToggle />
        </div>

        <div className="card p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center border-2 border-ink bg-hider" style={{ color: '#fffaf3' }}><Smartphone size={23} strokeWidth={2.3} /></div>
            <div className="min-w-0">
              <p className="text-[11px] font-extrabold uppercase tracking-[.14em] text-mute">Ober</p>
              <h2 className="text-2xl font-black leading-none text-ink">Aanmelden</h2>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <label className="label" htmlFor="waiter-name">Jouw naam</label>
              <input id="waiter-name" className="input mt-1" placeholder="bv. Seppe" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!initialCode} />
            </div>
            <div>
              <label className="label" htmlFor="waiter-code">Sessiecode</label>
              <input id="waiter-code" className="input tracking-widest text-center text-base mt-1" placeholder="000000" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && connect()} />
            </div>
            {viaKitchenQr && <p className="text-flag-dark text-xs font-medium">De keuken werkt enkel op een computer of tablet. Op een gsm kan je enkel als ober aanmelden — de sessiecode staat al ingevuld.</p>}
            {initialCode && <p className="text-seeker-dark text-xs">Sessiecode ingevuld via QR-code.</p>}
            {err && <p className="text-danger-dark text-sm font-medium">{err}</p>}
            <button onClick={connect} className="btn-primary min-h-[52px] w-full py-3 text-base" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" size={18} /> : <><Wifi size={18} /> Verbinden</>}
            </button>
            <p className="text-mute text-xs">Geen account of wachtwoord nodig. Je naam wordt onthouden op dit toestel.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
