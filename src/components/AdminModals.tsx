import { useState } from 'react';
import { Modal } from './Modal';
import { Loader as Loader2, Volume2, Users, Palette, Clock, Upload, Image as ImageIcon } from 'lucide-react';
import type { Product, Session, ProductAvailability, SoundType, Station } from '../lib/types';
import { errorMessage, fmtEUR, playNotificationSound, preloadSound } from '../lib/utils';
import { supabase } from '../lib/supabase';

interface ProductModalProps {
  product?: Product;
  sessionId: string;
  onClose: () => void;
  onSave: (p: Partial<Product> & { session_id: string }) => Promise<void>;
}

const EMOJIS = ['🛎️','🍔','🍟','🌭','🥨','🍕','🥗','🌮','🌯','🍜','🍝','🥘','🍖','🍗','🥩','🐟','🦐','🦪','🧆','🥞','🧇','🥓','🧀','🥪','🍿','🧂','🥤','🍺','🍻','🍷','🥂','🍹','☕','🍵','🧋','🥛','🍰','🎂','🧁','🍪','🍩','🍫','🍬','🍦','🍨','🥧','🍎','🍊','🍌','🍉','🍇','🍓','🍑','🥝','🍍','🥭','🥑','🥕','🥒','🌽','🍅','🥬','🥔','🍞','🥖','🥚','🍳'];

export function ProductModal({ product, sessionId, onClose, onSave }: ProductModalProps) {
  const [name, setName] = useState(product?.name || '');
  const [price, setPrice] = useState(String(product?.price ?? ''));
  const [emoji, setEmoji] = useState(product?.emoji || '🛎️');
  const [category, setCategory] = useState(product?.category || 'Overige');
  const [availability, setAvailability] = useState<ProductAvailability>(product?.availability || (product?.available === false ? 'unavailable' : 'available'));
  const [photoUrl, setPhotoUrl] = useState(product?.photo_url || '');
  const [vakjesOverride, setVakjesOverride] = useState(product?.vakjes_override != null ? String(product.vakjes_override) : '');
  const [station, setStation] = useState<Station>(product?.station ?? 'drink');
  const [prepSeconds, setPrepSeconds] = useState(product?.prep_seconds != null ? String(product.prep_seconds) : '');
  const [cost, setCost] = useState(product?.cost_price != null ? String(product.cost_price) : '');
  const [packQty, setPackQty] = useState('');
  const [packPrice, setPackPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Rekenhulp: "krat van 24 voor €18" -> inkoopprijs per stuk
  const perPiece = (() => {
    const q = Number(packQty.replace(',', '.')); const p = Number(packPrice.replace(',', '.'));
    return q > 0 && p >= 0 && packPrice.trim() !== '' ? p / q : null;
  })();
  const costNum = cost.trim() === '' ? null : Number(cost.replace(',', '.'));
  const priceNum = Math.max(0, Number(price.replace(',', '.')) || 0);
  const profitPerPiece = costNum != null && !Number.isNaN(costNum) ? priceNum - costNum : null;

  async function save() {
    if (!name.trim()) return setErr('Vul een productnaam in.');
    setBusy(true); setErr('');
    try {
      const vo = vakjesOverride.trim() === '' ? null : Math.max(0, parseInt(vakjesOverride) || 0);
      await onSave({
        id: product?.id,
        session_id: sessionId,
        name: name.trim(),
        price: priceNum,
        emoji,
        category: category.trim() || 'Overige',
        availability,
        photo_url: photoUrl.trim() || null,
        vakjes_override: vo,
        cost_price: costNum != null && !Number.isNaN(costNum) ? Math.max(0, costNum) : null,
        station,
        prep_seconds: station === 'food' && prepSeconds.trim() !== '' ? Math.max(0, Math.round(Number(prepSeconds) || 0)) || null : null,
      });
    } catch (e: unknown) {
      setErr(errorMessage(e, 'Opslaan mislukt.'));
    } finally { setBusy(false); }
  }

  const availabilityOptions: { value: ProductAvailability; label: string; desc: string; color: string }[] = [
    { value: 'available', label: 'Beschikbaar', desc: 'Normaal zichtbaar en bestelbaar', color: 'text-seeker-dark' },
    { value: 'unavailable', label: 'Niet beschikbaar', desc: 'Zichtbaar maar niet bestelbaar', color: ' ' },
    { value: 'hidden', label: 'Verborgen', desc: 'Volledig verborgen voor obers', color: 'text-ink' },
  ];

  return (
    <Modal open onClose={onClose} title={product ? 'Product aanpassen' : 'Product toevoegen'} size="lg">
      <div className="flex flex-col gap-3">
        <div>
          <label className="label">Naam</label>
          <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Prijs (€)</label>
            <input className="input mt-1" type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div>
            <label className="label">Categorie</label>
            <input className="input mt-1" value={category} onChange={(e) => setCategory(e.target.value)} />
          </div>
        </div>
        {/* Inkoopprijs */}
        <div className="card p-3 flex flex-col gap-2">
          <div>
            <label className="label">Inkoopprijs per stuk (€) — optioneel, enkel voor de statistieken</label>
            <input className="input mt-1" type="number" min="0" step="0.01" placeholder="bv. 0,75" value={cost} onChange={(e) => setCost(e.target.value)} />
            {profitPerPiece != null && (
              <p className={`text-xs mt-1 ${profitPerPiece >= 0 ? 'text-seeker-dark' : 'text-danger-dark'}`}>
                Winst per stuk: {fmtEUR(profitPerPiece)}{priceNum > 0 ? ` (${Math.round((profitPerPiece / priceNum) * 100)}% marge)` : ''}
              </p>
            )}
          </div>
          <div>
            <p className="text-ink text-xs mb-1">Rekenhulp: pak of krat</p>
            <div className="flex items-center gap-2 flex-wrap">
              <input className="input w-24" type="number" min="1" placeholder="aantal" value={packQty} onChange={(e) => setPackQty(e.target.value)} />
              <span className="text-ink text-xs">stuks voor €</span>
              <input className="input w-24" type="number" min="0" step="0.01" placeholder="prijs" value={packPrice} onChange={(e) => setPackPrice(e.target.value)} />
              {perPiece != null && (
                <button type="button" className="btn-ghost px-2.5 py-2 text-xs" onClick={() => setCost(perPiece.toFixed(4).replace(/0+$/, '').replace(/\.$/, ''))}>
                  = {fmtEUR(perPiece)} per stuk → gebruiken
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Keuken: drank of eten + timer */}
        <div>
          <label className="label">Keuken</label>
          <div className="grid grid-cols-2 gap-1.5 mt-1">
            {([['drink', '🥤 Drank'], ['food', '🍟 Eten']] as [Station, string][]).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => setStation(v)}
                className={`p-2.5 rounded-md text-sm font-semibold transition border ${station === v ? 'border-emerald-500/50 bg-emerald-500/[0.08] text-ink' : 'border-wash text-ink hover:border-wash'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {station === 'food' && (
            <div className="mt-2">
              <label className="label">Bereidingstijd timer (seconden, leeg = geen timer)</label>
              <input className="input mt-1" type="number" min="0" step="5" placeholder="bv. 120 voor 2 minuten" value={prepSeconds} onChange={(e) => setPrepSeconds(e.target.value)} />
            </div>
          )}
        </div>

        <div>
          <label className="label">Foto URL (optioneel)</label>
          <input className="input mt-1" placeholder="https://..." value={photoUrl} onChange={(e) => setPhotoUrl(e.target.value)} />
          {photoUrl && <img src={photoUrl} alt="" className="w-12 h-12 rounded object-cover mt-1.5" onError={(e) => (e.currentTarget.style.display = 'none')} />}
        </div>
        <div>
          <label className="label">Vakjes (leeg = automatisch berekend)</label>
          <input className="input mt-1" type="number" min="0" placeholder="auto" value={vakjesOverride} onChange={(e) => setVakjesOverride(e.target.value)} />
        </div>

        {/* 3-state availability */}
        <div>
          <label className="label">Zichtbaarheid</label>
          <div className="flex flex-col gap-1.5 mt-1">
            {availabilityOptions.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setAvailability(opt.value)}
                className={`p-2.5 rounded-md text-left transition border ${availability === opt.value ? 'border-emerald-500/50 bg-emerald-500/[0.08]' : 'border-wash hover:border-wash'}`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-sm font-semibold ${opt.color}`}>{opt.label}</span>
                  {availability === opt.value && <span className="text-seeker-dark text-xs">✓</span>}
                </div>
                <p className="text-ink text-xs mt-0.5">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="label">Icoon</label>
          <div className="flex flex-wrap gap-1 mt-1 max-h-28 overflow-y-auto bg-white rounded-md p-2">
            {EMOJIS.map((e) => (
              <button key={e} onClick={() => setEmoji(e)} className={`text-lg p-1 rounded ${emoji === e ? 'bg-emerald-500/20' : 'hover:bg-wash'}`}>{e}</button>
            ))}
          </div>
        </div>

        <button onClick={save} className="btn-primary py-2.5 text-sm" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" size={16} /> : 'Opslaan'}
        </button>
        {err && <p className="text-danger-dark text-xs">{err}</p>}
      </div>
    </Modal>
  );
}

interface SettingsModalProps {
  session: Session;
  sound: boolean;
  onClose: () => void;
  onSave: (patch: Partial<{
    event_name: string;
    vakje_value: number;
    timer_yellow: number;
    timer_orange: number;
    timer_red: number;
    timer_critical: number;
    sound_type: SoundType;
    sound_url: string | null;
    timer_sound_type: SoundType;
    timer_sound_url: string | null;
    food_sound_type: SoundType;
    food_sound_url: string | null;
    logo_url: string | null;
  }>, keepOpen?: boolean) => Promise<void>;
  onToggleSound: () => void;
}

function SoundPicker({ title, hint, options, type, url, busy, onType, onUpload }: {
  title: string;
  hint: string;
  options: { value: SoundType; label: string }[];
  type: SoundType;
  url: string | null;
  busy: boolean;
  onType: (t: SoundType) => void;
  onUpload: (file: File) => void;
}) {
  return (
    <section className="flex flex-col gap-2">
      <p className="section-title flex items-center gap-1"><Volume2 size={12} /> {title}</p>
      <p className="text-ink text-xs">{hint}</p>
      <div className="grid grid-cols-2 gap-2">
        {options.map((opt) => (
          <div key={opt.value} className="flex items-center gap-1">
            <button
              onClick={() => onType(opt.value)}
              className={`flex-1 p-2 rounded-md text-sm transition border text-left ${type === opt.value ? 'border-amber-500/50 bg-amber-500/[0.08] text-ink' : 'border-wash hover:border-wash text-ink'}`}
            >
              {opt.label}
            </button>
            <button onClick={() => playNotificationSound(opt.value, url)} className="btn-ghost p-1.5 text-xs" title="Testen">▶</button>
          </div>
        ))}
      </div>
      <div>
        <p className="label">Eigen geluid (MP3)</p>
        <div className="flex items-center gap-2 flex-wrap mt-1">
          <label className="btn-ghost px-3 py-2 text-sm cursor-pointer flex items-center gap-2 w-fit">
            <Upload size={14} /> Bestand kiezen
            <input type="file" accept="audio/mp3,audio/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); }} />
          </label>
          {url && (
            <button onClick={() => { onType('custom'); void playNotificationSound('custom', url); }} className="btn-ghost px-3 py-2 text-sm">▶ Eigen geluid testen</button>
          )}
        </div>
        {url && type === 'custom' && <p className="text-seeker-dark text-xs mt-1">Eigen geluid ingesteld en live</p>}
        {busy && <p className="text-ink text-xs mt-1">Bezig met uploaden...</p>}
      </div>
    </section>
  );
}

export function SettingsModal({ session, sound, onClose, onSave, onToggleSound }: SettingsModalProps) {
  const [name, setName] = useState(session.event_name);
  const [vv, setVv] = useState(String(session.vakje_value));
  const [ty, setTy] = useState(String(session.timer_yellow ?? 5));
  const [to, setTo] = useState(String(session.timer_orange ?? 8));
  const [tr, setTr] = useState(String(session.timer_red ?? 10));
  const [tc, setTc] = useState(String(session.timer_critical ?? 15));
  const [soundType, setSoundType] = useState<SoundType>(session.sound_type ?? 'beep');
  const [soundUrl, setSoundUrl] = useState<string | null>(session.sound_url ?? null);
  const [timerSoundType, setTimerSoundType] = useState<SoundType>(session.timer_sound_type ?? 'alert');
  const [timerSoundUrl, setTimerSoundUrl] = useState<string | null>(session.timer_sound_url ?? null);
  const [foodSoundType, setFoodSoundType] = useState<SoundType>(session.food_sound_type ?? 'chime');
  const [foodSoundUrl, setFoodSoundUrl] = useState<string | null>(session.food_sound_url ?? null);
  const [logoUrl, setLogoUrl] = useState<string | null>(session.logo_url ?? null);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [err, setErr] = useState('');

  async function uploadLogo(file: File) {
    setLogoBusy(true); setErr('');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      // Unieke bestandsnaam zodat browser/CDN geen oud gecachet logo toont
      const path = `${session.id}/logo-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('klj-logos').upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) throw upErr;
      const { data: urlData } = supabase.storage.from('klj-logos').getPublicUrl(path);
      setLogoUrl(urlData.publicUrl);
      await onSave({ logo_url: urlData.publicUrl }, true);
    } catch (e: unknown) {
      setErr('Logo upload mislukt: ' + errorMessage(e));
    } finally {
      setLogoBusy(false);
    }
  }

  async function uploadSound(file: File) {
    setBusy(true); setErr('');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'mp3';
      // Unieke bestandsnaam per upload: anders blijft de browser/CDN het oude geluid serveren.
      const path = `${session.id}/sound-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('klj-sounds').upload(path, file, { contentType: file.type || undefined });
      if (upErr) throw upErr;
      const { data: urlData } = supabase.storage.from('klj-sounds').getPublicUrl(path);
      // Meteen opslaan op de sessie, zodat alle schermen het direct krijgen (zonder op "Opslaan" te hoeven drukken).
      const { error: dbErr } = await supabase
        .from('klj_sessions')
        .update({ sound_type: 'custom', sound_url: urlData.publicUrl })
        .eq('id', session.id);
      if (dbErr) throw dbErr;
      setSoundUrl(urlData.publicUrl);
      setSoundType('custom');
      const buf = await preloadSound(urlData.publicUrl);
      if (!buf) setErr('Geluid opgeslagen, maar dit audiobestand kon niet direct gedecodeerd worden (probeer een standaard MP3/WAV).');
      void playNotificationSound('custom', urlData.publicUrl);
    } catch (e: unknown) {
      alert('Upload mislukt: ' + errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // Upload een eigen geluid voor "timer" of "eten-keuken" en zet het meteen live
  async function uploadExtraSound(kind: 'timer' | 'food', file: File) {
    setBusy(true); setErr('');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'mp3';
      const path = `${session.id}/${kind}-sound-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('klj-sounds').upload(path, file, { contentType: file.type || undefined });
      if (upErr) throw upErr;
      const { data: urlData } = supabase.storage.from('klj-sounds').getPublicUrl(path);
      const patch = kind === 'timer'
        ? { timer_sound_type: 'custom', timer_sound_url: urlData.publicUrl }
        : { food_sound_type: 'custom', food_sound_url: urlData.publicUrl };
      const { error: dbErr } = await supabase.from('klj_sessions').update(patch).eq('id', session.id);
      if (dbErr) throw dbErr;
      if (kind === 'timer') { setTimerSoundUrl(urlData.publicUrl); setTimerSoundType('custom'); }
      else { setFoodSoundUrl(urlData.publicUrl); setFoodSoundType('custom'); }
      const buf = await preloadSound(urlData.publicUrl);
      if (!buf) setErr('Geluid opgeslagen, maar dit audiobestand kon niet direct gedecodeerd worden (probeer een standaard MP3/WAV).');
      void playNotificationSound('custom', urlData.publicUrl);
    } catch (e: unknown) {
      alert('Upload mislukt: ' + errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true); setErr('');
    try {
      const parseMin = (raw: string, fallback: number) => {
        if (raw.trim() === '') return fallback;
        const n = Number(raw);
        return Number.isNaN(n) ? fallback : Math.max(0, n);
      };
      const parsedVv = Number(vv.replace(',', '.'));
      await onSave({
        event_name: name.trim() || 'KLJ',
        vakje_value: !Number.isNaN(parsedVv) && parsedVv > 0 ? parsedVv : 0.5,
        timer_yellow: parseMin(ty, 5),
        timer_orange: parseMin(to, 8),
        timer_red: parseMin(tr, 10),
        timer_critical: parseMin(tc, 15),
        sound_type: soundType,
        sound_url: soundUrl,
        timer_sound_type: timerSoundType,
        timer_sound_url: timerSoundUrl,
        food_sound_type: foodSoundType,
        food_sound_url: foodSoundUrl,
        logo_url: logoUrl,
      });
    } catch (e: unknown) {
      setErr(errorMessage(e, 'Opslaan mislukt — onbekende fout.'));
    } finally { setBusy(false); }
  }

  const soundOptions: { value: SoundType; label: string }[] = [
    { value: 'beep', label: 'Beep' },
    { value: 'chime', label: 'Chime (3 noten)' },
    { value: 'ding', label: 'Ding' },
    { value: 'alert', label: 'Alert (2-toon)' },
  ];

  return (
    <Modal open onClose={onClose} title="Instellingen" size="lg">
      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-2">
          <p className="section-title flex items-center gap-1"><Palette size={12} /> Algemeen</p>
          <div>
            <label className="label">Naam evenement</label>
            <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Waarde per vakje (€)</label>
            <input className="input mt-1" type="number" step="0.25" value={vv} onChange={(e) => setVv(e.target.value)} />
            <p className="text-ink text-xs mt-1">Voorbeeld: Cola €2,00 = 4 vakjes bij €0,50/vakje</p>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <p className="section-title flex items-center gap-1"><Clock size={12} /> Vergeten-bestelling timers (minuten)</p>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Geel</label><input className="input mt-1" type="number" min="0" value={ty} onChange={(e) => setTy(e.target.value)} /></div>
            <div><label className="label">Oranje</label><input className="input mt-1" type="number" min="0" value={to} onChange={(e) => setTo(e.target.value)} /></div>
            <div><label className="label">Rood</label><input className="input mt-1" type="number" min="0" value={tr} onChange={(e) => setTr(e.target.value)} /></div>
            <div><label className="label">Kritiek</label><input className="input mt-1" type="number" min="0" value={tc} onChange={(e) => setTc(e.target.value)} /></div>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <p className="section-title flex items-center gap-1"><ImageIcon size={12} /> KLJ Logo</p>
          <p className="text-ink text-xs">Upload het KLJ-logo. Het verschijnt bovenaan op elke geprinte bon en op de QR-prints.</p>
          <div className="flex items-center gap-3 flex-wrap">
            {logoUrl && (
              <div className="w-20 h-20 rounded-md bg-white p-1 flex items-center justify-center flex-none">
                <img src={logoUrl} alt="logo" className="max-w-full max-h-full object-contain" />
              </div>
            )}
            <label className="btn-ghost px-3 py-2 text-sm cursor-pointer flex items-center gap-2 w-fit">
              {logoBusy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Logo kiezen
              <input
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,image/webp"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLogo(f); }}
              />
            </label>
            {logoUrl && (
              <button onClick={() => setLogoUrl(null)} className="btn-ghost px-2 py-1.5 text-xs text-danger-dark">Verwijderen</button>
            )}
          </div>
          {logoUrl && <p className="text-seeker-dark text-xs">Logo ingesteld</p>}
        </section>

        <section className="flex flex-col gap-2">
          <p className="section-title flex items-center gap-1"><Volume2 size={12} /> Geluid bij nieuwe bestelling (host, drank-keuken, obers)</p>
          <button onClick={onToggleSound} className="card p-2.5 text-left flex items-center justify-between hover:bg-wash">
            <span className="text-sm">Geluid aan/uit</span>
            <span className={`badge ${sound ? 'bg-emerald-500/15 text-seeker-dark' : 'bg-wash text-ink'}`}>{sound ? 'Aan' : 'Uit'}</span>
          </button>
          <div className="flex flex-col gap-1.5">
            <p className="label">Geluidstype</p>
            <div className="grid grid-cols-2 gap-2">
              {soundOptions.map((opt) => (
                <div key={opt.value} className="flex items-center gap-1">
                  <button
                    onClick={() => setSoundType(opt.value)}
                    className={`flex-1 p-2 rounded-md text-sm transition border text-left ${soundType === opt.value ? 'border-emerald-500/50 bg-emerald-500/[0.08] text-ink' : 'border-wash hover:border-wash text-ink'}`}
                  >
                    {opt.label}
                  </button>
                  <button
                    onClick={() => playNotificationSound(opt.value, soundUrl)}
                    className="btn-ghost p-1.5 text-xs"
                    title="Preview"
                  >
                    ▶
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div>
            <p className="label">Eigen geluid (MP3)</p>
            <label className="btn-ghost px-3 py-2 text-sm cursor-pointer mt-1 flex items-center gap-2 w-fit">
              <Upload size={14} /> Bestand kiezen
              <input
                type="file"
                accept="audio/mp3,audio/*"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadSound(f); }}
              />
            </label>
            {soundUrl && (
              <button onClick={() => { setSoundType('custom'); void playNotificationSound('custom', soundUrl); }} className="btn-ghost px-3 py-2 text-sm mt-1">▶ Eigen geluid testen</button>
            )}
            {soundUrl && soundType === 'custom' && (
              <p className="text-seeker-dark text-xs mt-1">Eigen geluid ingesteld en live bij iedereen</p>
            )}
            {busy && <p className="text-ink text-xs mt-1">Bezig met uploaden...</p>}
          </div>
        </section>

        <SoundPicker
          title="Geluid nieuwe bestelling in de eten-keuken"
          hint="Dit geluid klinkt enkel op het eten-scherm als er iets voor de eten-keuken binnenkomt, zodat je het verschil met de drank-keuken hoort."
          options={soundOptions}
          type={foodSoundType}
          url={foodSoundUrl}
          busy={busy}
          onType={setFoodSoundType}
          onUpload={(f) => uploadExtraSound('food', f)}
        />

        <SoundPicker
          title="Timer-geluid (eten-keuken)"
          hint="Dit geluid klinkt als een timer van bv. de frituurmix afloopt."
          options={soundOptions}
          type={timerSoundType}
          url={timerSoundUrl}
          busy={busy}
          onType={setTimerSoundType}
          onUpload={(f) => uploadExtraSound('timer', f)}
        />

        <button onClick={save} className="btn-primary py-2.5 text-sm" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" size={16} /> : 'Opslaan'}
        </button>
        {err && <p className="text-danger-dark text-xs">{err}</p>}
      </div>
    </Modal>
  );
}

interface UsersModalProps {
  waiters: string[];
  onClose: () => void;
}

export function UsersModal({ waiters, onClose }: UsersModalProps) {
  return (
    <Modal open onClose={onClose} title="Obers">
      <div className="flex flex-col gap-2">
        <p className="text-ink text-sm">{waiters.length} ober(s) actief</p>
        {waiters.length === 0 && <p className="text-ink text-sm">Nog geen obers verbonden.</p>}
        <div className="flex flex-col gap-1">
          {waiters.map((w) => (
            <div key={w} className="card p-2 flex items-center gap-2 text-sm">
              <Users size={14} className="text-seeker-dark" /> {w}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
