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
      <header className="relative flex items-center gap-3 overflow-hidden border-b-2 border-wash bg-paper px-5 py-4 sm:px-8">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center border-2 border-ink bg-signal"><ShoppingBasket size={24} strokeWidth={2.5} /></div>
        <div className="min-w-0">
          <p className="text-sm font-extrabold uppercase tracking-[.14em]">KLJ Bestellen</p>
          <p className="text-[11px] font-medium text-mute">Kies je werkpost</p>
        </div>
        <div className="ml-auto"><ThemePicker /></div>
      </header>

      <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-3 px-5 py-7 sm:px-8">
        <button onClick={() => go(onWaiter)} className="card-hover group flex min-h-[88px] items-center gap-4 p-4 text-left sm:p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center border-2 border-ink bg-hider" style={{ color: '#fffaf3' }}><Smartphone size={27} /></div>
          <div className="min-w-0 flex-1">
            <p className="text-xl font-extrabold leading-tight">Ober</p>
            <p className="mt-0.5 text-xs font-medium text-mute">Bestellingen opnemen</p>
          </div>
          <span className="text-3xl font-black" aria-hidden="true">→</span>
        </button>

        <button onClick={() => go(onKitchen)} className="card-hover group flex min-h-[88px] items-center gap-4 p-4 text-left sm:p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center border-2 border-ink bg-flag text-ink"><Flame size={27} /></div>
          <div className="min-w-0 flex-1">
            <p className="text-xl font-extrabold leading-tight">Keuken</p>
            <p className="mt-0.5 text-xs font-medium text-mute">Bereiden en afwerken</p>
          </div>
          <span className="text-3xl font-black" aria-hidden="true">→</span>
        </button>

        <button onClick={() => go(onHost)} className="card-hover group flex min-h-[88px] items-center gap-4 p-4 text-left sm:p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center border-2 border-ink bg-ink" style={{ color: 'var(--paper)' }}><Monitor size={27} /></div>
          <div className="min-w-0 flex-1">
            <p className="text-xl font-extrabold leading-tight">Beheer</p>
            <p className="mt-0.5 text-xs font-medium text-mute">Sessies, producten en statistieken</p>
          </div>
          <span className="text-3xl font-black" aria-hidden="true">→</span>
        </button>
      </section>

      <p className="mx-auto w-full max-w-2xl px-5 pb-6 text-[11px] font-medium text-mute sm:px-8">Scan de QR of vul de sessiecode in.</p>
    </main>
  );
}
