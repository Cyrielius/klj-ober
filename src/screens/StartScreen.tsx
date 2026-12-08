import { Monitor, Smartphone, Flame, ShoppingBasket } from 'lucide-react';
import { unlockAudio } from '../lib/utils';
import { ThemePicker } from '../components/ThemeControls';

interface Props {
  onHost: () => void;
  onWaiter: () => void;
  onKitchen: () => void;
}

export function StartScreen({ onHost, onWaiter, onKitchen }: Props) {
  const go = (fn: () => void) => { unlockAudio(); fn(); };
  return (
    <main className="min-h-dvh flex flex-col bg-paper text-ink">
      <header className="relative flex min-h-[15rem] flex-col justify-between overflow-hidden border-b-[3px] border-ink bg-paper px-5 pb-6 pt-8 sm:px-8">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-20 text-ink">
          <svg className="h-full w-full" viewBox="0 0 360 240" preserveAspectRatio="xMidYMid slice">
            <path d="M-20 45 C50 5 110 75 180 35 S300 5 390 50 M-20 90 C50 50 110 120 180 80 S300 50 390 95 M-20 150 C50 110 110 180 180 140 S300 110 390 155 M-20 205 C50 165 110 235 180 195 S300 165 390 210" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </div>
        <div className="relative flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center border-2 border-ink bg-signal"><ShoppingBasket size={27} strokeWidth={2.5} /></div>
          <p className="text-sm font-extrabold uppercase tracking-[.14em]">KLJ • Bestellen</p>
        </div>
        <div className="relative mt-8">
          <h1 className="text-5xl font-black leading-[.92] tracking-tight sm:text-6xl">KLJ<br />BESTELSYSTEEM</h1>
          <p className="mt-4 max-w-md text-base font-semibold">Bestellingen vlot verwerken. Van toog tot keuken, alles op één plek.</p>
        </div>
      </header>

      <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-4 px-5 py-7 sm:px-8">
        <div className="card flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-extrabold">Weergave op dit toestel</p>
            <p className="text-xs text-mute">Je keuze wordt op deze gsm of browser onthouden.</p>
          </div>
          <ThemePicker />
        </div>

        <div className="mb-1 flex items-end justify-between gap-3">
          <div><p className="text-xs font-extrabold uppercase tracking-widest text-mute">Start hier</p><h2 className="mt-1 text-2xl font-extrabold">Kies je werkpost</h2></div>
          <span className="border-2 border-ink bg-white px-2 py-1 text-xs font-bold">LIVE SYSTEEM</span>
        </div>

        <button onClick={() => go(onWaiter)} className="card-hover group flex min-h-[100px] items-center gap-4 p-4 text-left sm:p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center border-2 border-ink bg-hider text-ink"><Smartphone size={27} /></div>
          <div className="min-w-0 flex-1"><p className="text-xl font-extrabold">Ober / Bestellingen</p><p className="mt-1 text-sm text-mute">Nieuwe bestellingen opnemen en opvolgen.</p></div>
          <span className="text-3xl font-black" aria-hidden="true">→</span>
        </button>

        <button onClick={() => go(onKitchen)} className="card-hover group flex min-h-[100px] items-center gap-4 p-4 text-left sm:p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center border-2 border-ink bg-flag text-ink"><Flame size={27} /></div>
          <div className="min-w-0 flex-1"><p className="text-xl font-extrabold">Keuken / Toog</p><p className="mt-1 text-sm text-mute">Bekijk, bereid en werk bestellingen af.</p></div>
          <span className="text-3xl font-black" aria-hidden="true">→</span>
        </button>

        <button onClick={() => go(onHost)} className="card-hover group flex min-h-[100px] items-center gap-4 p-4 text-left sm:p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center border-2 border-ink bg-ink text-ink"><Monitor size={27} /></div>
          <div className="min-w-0 flex-1"><p className="text-xl font-extrabold">Beheer</p><p className="mt-1 text-sm text-mute">Sessie, producten en instellingen beheren.</p></div>
          <span className="text-3xl font-black" aria-hidden="true">→</span>
        </button>
        <p className="pt-2 text-center text-xs font-semibold text-mute">Realtime synchronisatie tussen alle toestellen</p>
      </section>
    </main>
  );
}
