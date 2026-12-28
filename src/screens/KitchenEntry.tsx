import { useState } from 'react';
import { ArrowLeft, Loader2, Flame } from 'lucide-react';
import { joinSession } from '../lib/db';
import { errorMessage, unlockAudio } from '../lib/utils';
import { ThemeToggle } from '../components/ThemeControls';
import type { Session, Station } from '../lib/types';

interface Props {
  onBack: () => void;
  onJoin: (s: Session, name: string, station: Station) => void;
}

export function KitchenEntry({ onBack, onJoin }: Props) {
  const initialCode = (() => {
    try {
      const p = new URLSearchParams(window.location.search).get('code');
      return p ? p.replace(/\D/g, '').slice(0, 6) : '';
    } catch { return ''; }
  })();
  const initialStation: Station | null = (() => {
    try {
      const p = new URLSearchParams(window.location.search).get('station');
      return p === 'food' ? 'food' : p === 'drink' ? 'drink' : null;
    } catch { return null; }
  })();
  const [station, setStation] = useState<Station | null>(initialStation);
  const [name, setName] = useState('');
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function connect() {
    unlockAudio();
    if (!station) return setErr('Kies eerst: drank of eten.');
    if (!name.trim()) return setErr('Vul je naam in.');
    if (!code.trim()) return setErr('Vul de sessiecode in.');
    setBusy(true); setErr('');
    try {
      const result = await joinSession(code.trim(), '', 'kitchen', name.trim());
      if (!result.session) return setErr(result.error || 'Sessie niet gevonden.');
      onJoin(result.session, name.trim(), station);
    } catch (e: unknown) { setErr(errorMessage(e, 'Fout bij verbinden.')); }
    finally { setBusy(false); }
  }

  return (
    <div className="min-h-full flex flex-col p-4 max-w-md mx-auto w-full">
      <div className="mb-4 flex items-center justify-between gap-2">
        <button onClick={onBack} className="btn-ghost px-2.5 py-1.5 self-start text-sm"><ArrowLeft size={16} /> Terug</button>
        <ThemeToggle />
      </div>
      <div className="flex items-center gap-2.5 mb-4">
        <div className="w-10 h-10 rounded-md bg-amber-500/10 flex items-center justify-center"><Flame className="text-flag-dark" size={20} /></div>
        <h2 className="text-lg font-bold text-ink">Keuken aanmelden</h2>
      </div>
      <div className="flex flex-col gap-3">
        <div>
          <label className="label">Welke keuken?</label>
          <div className="grid grid-cols-2 gap-2 mt-1">
            {([['drink', '🥤', 'Drank'], ['food', '🍟', 'Eten']] as [Station, string, string][]).map(([v, emoji, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => setStation(v)}
                className={`p-4 rounded-lg border text-center transition ${station === v ? 'border-amber-500/60 bg-amber-500/[0.1] text-ink' : 'border-wash text-ink hover:border-wash'}`}
              >
                <span className="text-3xl block mb-1">{emoji}</span>
                <span className="text-sm font-bold">{label}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label">Jouw naam</label>
          <input className="input mt-1" placeholder="bv. Jef" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!initialCode} />
        </div>
        <div>
          <label className="label">Sessiecode</label>
          <input className="input tracking-widest text-center text-base mt-1" placeholder="000000" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && connect()} autoFocus={!!initialCode} />
        </div>
        {initialCode && <p className="text-seeker-dark text-xs">Sessiecode ingevuld via QR-code.</p>}
        {err && <p className="text-danger-dark text-xs">{err}</p>}
        <button onClick={connect} className="btn-primary py-3 text-sm" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" size={16} /> : <><Flame size={16} /> Verbinden</>}
        </button>
        <p className="text-ink text-xs">Vul je naam in zodat andere keukenmedewerkers zien wie waarmee bezig is.</p>
      </div>
    </div>
  );
}
