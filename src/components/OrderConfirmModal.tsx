import { X, CheckCircle2, MapPin, Flame, Clock, User } from 'lucide-react';
import type { OrderItem } from '../lib/types';
import { fmtEUR, vakjesFor } from '../lib/utils';

interface Props {
  items: OrderItem[];
  table: string;
  orderNum?: number;
  vakjeValue: number;
  /** Aantal bestellingen dat vóór deze in de wachtrij staat. null/undefined = niet tonen. */
  queueAhead?: number | null;
  /** Naam van de keukenmedewerker die er nu aan werkt (indien al geclaimd). */
  claimedBy?: string | null;
  /** Bestelling is offline opgeslagen en nog niet verstuurd. */
  offline?: boolean;
  onClose: () => void;
}

export function OrderConfirmModal({ items, table, orderNum, vakjeValue, queueAhead, claimedBy, offline, onClose }: Props) {
  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const vakjes = items.reduce((s, i) => s + vakjesFor(i.price, vakjeValue, i.vakjes_override) * i.qty, 0);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="card w-full max-w-md p-6 animate-pop">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-full bg-emerald-500/15 text-seeker-dark flex items-center justify-center">
              <CheckCircle2 size={22} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-ink">Bestelling verzonden</h3>
              {orderNum && <p className="text-ink text-xs">#{orderNum}</p>}
            </div>
          </div>
          <button onClick={onClose} className="btn-ghost p-1.5"><X size={18} /></button>
        </div>

        {/* Wachtrijpositie (live) */}
        {offline ? (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-flag-dark text-sm">
            <Clock size={16} /> Offline opgeslagen — wordt verzonden zodra je weer verbinding hebt.
          </div>
        ) : claimedBy ? (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-sky-500/20 bg-sky-500/10 px-3 py-2 text-hider-dark text-sm font-semibold">
            <User size={16} /> Wordt nu gemaakt door {claimedBy}
          </div>
        ) : queueAhead != null ? (
          queueAhead === 0 ? (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-seeker-dark text-sm font-semibold">
              <Flame size={16} /> Volgende aan de beurt
            </div>
          ) : (
            <div className="mb-4 flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2">
              <div className="flex items-center gap-2 text-flag-dark text-sm font-semibold">
                <Clock size={16} /> In de wachtrij
              </div>
              <div className="text-right">
                <span className="text-2xl font-black text-flag-dark font-mono">{queueAhead + 1}e</span>
                <p className="text-flag-dark text-[11px] leading-none">{queueAhead} {queueAhead === 1 ? 'bestelling' : 'bestellingen'} voor jou</p>
              </div>
            </div>
          )
        ) : null}

        {/* Table */}
        <div className="flex items-center gap-2 mb-4">
          <MapPin size={16} className="text-ink" />
          <span className="text-ink text-sm">Tafel</span>
          <span className="text-2xl font-black text-ink font-mono">{table}</span>
        </div>

        {/* Items */}
        <div className="card divide-y divide-white/[0.06] overflow-hidden mb-4">
          {items.map((it, i) => (
            <div key={i} className="p-3 flex items-center gap-3">
              <span className="bg-wash rounded-md px-2.5 py-1 font-mono text-base font-black text-ink shrink-0">
                {it.qty}×
              </span>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-ink text-sm">{it.name}</p>
                {it.is_box && it.box_items && (
                  <div className="mt-1 flex flex-col gap-0.5">
                    {it.box_items.map((bi, j) => (
                      <span key={j} className="text-ink text-xs flex items-center gap-1">
                        <span className="font-mono">{bi.qty}×</span> {bi.emoji} {bi.name}
                      </span>
                    ))}
                  </div>
                )}
                {it.note && <p className="text-flag-dark text-xs mt-0.5">&gt;&gt; {it.note}</p>}
              </div>
              <span className="text-seeker-dark text-sm font-semibold shrink-0">{fmtEUR(it.price * it.qty)}</span>
            </div>
          ))}
        </div>

        {/* Totals */}
        <div className="flex items-center justify-between px-1 mb-5">
          <div className="flex items-baseline gap-3">
            <div>
              <span className="text-ink text-sm">Totaal: </span>
              <span className="font-bold text-xl text-ink">{fmtEUR(total)}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-violet-500/10 border border-violet-500/20 rounded-lg px-4 py-2">
            <span className="text-3xl font-black text-violet-dark font-mono">{vakjes}</span>
            <span className="text-violet-dark text-sm font-semibold">vakjes</span>
          </div>
        </div>

        <button onClick={onClose} className="btn-primary w-full py-3 text-sm font-semibold">
          Oké
        </button>
      </div>
    </div>
  );
}
