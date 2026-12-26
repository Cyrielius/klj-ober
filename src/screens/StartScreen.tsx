import { ArrowRight, Flame, Monitor, ShoppingBasket, Smartphone } from 'lucide-react';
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
    <main className="start-screen flex min-h-dvh flex-col text-ink">
      <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 pb-6 pt-5 sm:px-8 sm:pb-8 sm:pt-7">
        <header className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center border-2 border-ink bg-signal"><ShoppingBasket size={24} strokeWidth={2.5} /></div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-extrabold uppercase leading-tight tracking-[.14em] sm:text-sm">KLJ Bestellen</p>
            <p className="text-[11px] font-medium text-mute">Bestelsysteem</p>
          </div>
          <ThemePicker hideLabelsOnMobile />
        </header>

        <section className="flex flex-1 flex-col justify-center py-9 sm:py-12">
          <div className="mb-6 max-w-xl sm:mb-8">
            <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[.16em] text-hider-dark">Werkpost</p>
            <h1 className="text-3xl font-black leading-none tracking-tight sm:text-4xl">Kies je werkpost</h1>
            <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-mute">Meld je aan met je naam en de sessiecode van de host.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <button onClick={() => go(onWaiter)} className="start-role-card group flex min-h-[116px] items-center gap-4 p-4 text-left sm:col-span-2 sm:min-h-[120px] sm:gap-5 sm:p-5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center border-2 border-ink bg-hider sm:h-16 sm:w-16" style={{ color: '#fffaf3' }}><Smartphone size={28} strokeWidth={2.2} className="sm:h-8 sm:w-8" /></div>
              <div className="min-w-0 flex-1">
                <p className="text-xl font-extrabold leading-tight sm:text-2xl">Ober</p>
                <p className="mt-1 text-sm font-medium text-mute">Bestellingen opnemen</p>
              </div>
              <ArrowRight className="shrink-0 transition-transform group-hover:translate-x-1" size={26} strokeWidth={2.4} aria-hidden="true" />
            </button>

            <button onClick={() => go(onKitchen)} className="start-role-card group hidden min-h-[96px] items-center gap-4 p-4 text-left sm:flex sm:p-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center border-2 border-ink bg-flag text-ink"><Flame size={24} strokeWidth={2.2} /></div>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-extrabold leading-tight">Keuken</p>
                <p className="mt-0.5 text-xs font-medium text-mute">Bereiden en afwerken</p>
              </div>
              <ArrowRight className="shrink-0 transition-transform group-hover:translate-x-1" size={22} strokeWidth={2.4} aria-hidden="true" />
            </button>

            <button onClick={() => go(onHost)} className="start-role-card group hidden min-h-[96px] items-center gap-4 p-4 text-left sm:flex sm:p-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center border-2 border-ink bg-ink" style={{ color: 'var(--paper)' }}><Monitor size={24} strokeWidth={2.2} /></div>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-extrabold leading-tight">Beheer</p>
                <p className="mt-0.5 text-xs font-medium text-mute">Sessies, producten en statistieken</p>
              </div>
              <ArrowRight className="shrink-0 transition-transform group-hover:translate-x-1" size={22} strokeWidth={2.4} aria-hidden="true" />
            </button>
          </div>
        </section>

        <p className="w-full text-xs font-medium text-mute">Scan de QR of vul de sessiecode in.</p>
      </div>
    </main>
  );
}
