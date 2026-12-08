import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import { fmtCountdown } from '../lib/utils';

/** Huidige tijd in ms, ververst elke seconde (voor lopende timers). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Tikkende aftelling tot `endsAt`; toont "Klaar!" zodra de tijd om is. */
export function Countdown({ endsAt, className = '' }: { endsAt: string; className?: string }) {
  const now = useNow();
  const remaining = (new Date(endsAt).getTime() - now) / 1000;
  if (remaining <= 0) {
    return <span className={`inline-flex items-center gap-1 font-bold text-danger-dark animate-pulse ${className}`}><Timer size={12} /> Klaar!</span>;
  }
  return <span className={`inline-flex items-center gap-1 font-mono font-semibold text-flag-dark ${className}`}><Timer size={12} /> {fmtCountdown(remaining)}</span>;
}
