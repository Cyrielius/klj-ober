import { useState } from 'react';
import { Clock, ChevronDown, AlertTriangle, RotateCcw } from 'lucide-react';
import type { Order, OrderStatus } from '../lib/types';
import { Countdown } from './Countdown';
import { fmtEUR, fmtTime, waitMinutesFrozen, statusLabel, advanceLabel, revertLabel, nextStatus, prevStatus } from '../lib/utils';

export interface TimerThresholds {
  yellow: number;
  orange: number;
  red: number;
  critical: number;
}

interface Props {
  order: Order;
  expanded: boolean;
  onToggle: () => void;
  onAdvance?: (o: Order) => void;
  onRevert?: (o: Order) => void;
  onEdit?: (o: Order) => void;
  onCancel?: (o: Order) => void;
  onPrint?: (o: Order) => void;
  onDetails?: (o: Order) => void;
  compact?: boolean;
  timers?: TimerThresholds;
  showRevert?: boolean;
}

export function OrderCard({ order, expanded, onToggle, onAdvance, onRevert, onEdit, onCancel, onPrint, onDetails, compact, timers, showRevert }: Props) {
  const t = timers ?? { yellow: 5, orange: 8, red: 10, critical: 15 };
  const [confirmAction, setConfirmAction] = useState<'advance' | 'cancel' | 'revert' | null>(null);
  const frozen = (order.status === 'done' || order.status === 'completed') && (order.completed_at || order.picked_up_at);
  const min = waitMinutesFrozen(order);

  const statusBadge =
    order.status === 'pending'
      ? <span className="badge bg-emerald-500/15 text-seeker-dark">{statusLabel('pending')}</span>
      : order.status === 'done'
      ? <span className="badge bg-sky-500/15 text-hider-dark">{statusLabel('done')}</span>
      : order.status === 'completed'
      ? <span className="badge bg-wash text-ink">{statusLabel('completed')}</span>
      : <span className="badge bg-red-500/15 text-danger-dark">{statusLabel('cancelled')}</span>;

  const isUrgent = order.status === 'pending' && min >= t.critical;
  const isRed    = order.status === 'pending' && min >= t.red;
  const isOrange = order.status === 'pending' && min >= t.orange;
  const isYellow = order.status === 'pending' && min >= t.yellow;

  const borderClass = isUrgent ? 'border-red-500/60 animate-urgent'
    : isRed    ? 'border-red-500/40'
    : isOrange ? 'border-amber-500/40'
    : isYellow ? 'border-yellow-500/30'
    : 'border-wash';

  const minColor = isUrgent ? 'text-danger-dark'
    : isRed    ? 'text-danger-dark'
    : isOrange ? 'text-flag-dark'
    : isYellow ? 'text-flag-dark'
    : 'text-ink';

  const canAdvance = onAdvance && nextStatus(order.status) !== null;
  const canRevert  = showRevert && onRevert && prevStatus(order.status) !== null;

  function handleAdvance() {
    if (!onAdvance) return;
    onAdvance(order);
  }

  return (
    <div className={`card border ${borderClass} overflow-hidden`}>
      <button
        onClick={onToggle}
        className="w-full p-3 flex items-start justify-between gap-3 text-left"
      >
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold text-ink font-mono">#{order.num}</span>
            <span className="text-xs text-ink">Tafel: {order.table_name}</span>
            <span className="text-xs text-ink">Ober: {order.waiter}</span>
            {statusBadge}
            <span className="badge bg-wash text-ink text-[10px]">{order.station === 'food' ? '🍟 Eten' : '🥤 Drank'}</span>
          </div>
          {isUrgent && (
            <div className="flex items-center gap-1 text-danger-dark text-xs font-semibold">
              <AlertTriangle size={12} /> Wacht al {min} minuten — dringend
            </div>
          )}
        </div>
        <div className={`text-xs flex items-center gap-1 ${minColor} flex-none`}>
          <Clock size={12} />
          <span className="font-mono">{fmtTime(order.created_at)}</span>
          <span>·</span>
          <span className="font-bold">{min}m</span>
          {frozen && <span className="text-ink">⏸</span>}
          <ChevronDown size={14} className={`transition-transform ${expanded ? 'rotate-180' : ''} text-ink`} />
        </div>
      </button>

      {expanded && (
        <div className="px-3 pb-2 flex flex-col gap-1 border-t border-wash pt-2">
          {order.items.map((it, i) => (
            <div key={i} className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <span className="bg-wash rounded px-1.5 py-0.5 text-xs font-mono font-bold">{it.qty}×</span>
                <span className="text-ink">{it.name}</span>
                {it.from_box && <span className="text-ink text-[10px]">uit {it.from_box}</span>}
                {it.note && <span className="text-flag-dark text-xs italic">— {it.note}</span>}
                {it.timer_ends_at && !it.timer_done && <Countdown endsAt={it.timer_ends_at} className="text-xs" />}
                {it.timer_done && <span className="text-seeker-dark text-xs">✓ klaar</span>}
              </span>
              <span className="text-ink text-xs">{it.info_only ? 'onderdeel van box' : fmtEUR(it.price * it.qty)}</span>
            </div>
          ))}
          {order.note && <p className="text-flag-dark text-xs italic mt-1">Opmerking: {order.note}</p>}
        </div>
      )}

      {expanded && (
        <div className="px-3 pb-3 pt-2 border-t border-wash">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3 text-xs">
              <span className="text-ink font-semibold">{fmtEUR(order.total)}</span>
              <span className="badge bg-violet-500/10 text-violet-dark">{order.vakjes} vakjes</span>
            </div>
            {onDetails && (
              <button onClick={() => onDetails(order)} className="btn-ghost px-3 py-1.5 text-xs">
                Details
              </button>
            )}
          </div>

          {confirmAction ? (
            <div className="flex flex-col gap-2 p-2 bg-wash rounded-md">
              <p className="text-xs text-ink text-center">
                {confirmAction === 'advance'
                  ? `Bestelling #${order.num} afronden als "${statusLabel(nextStatus(order.status)!)}"?`
                  : confirmAction === 'revert'
                    ? `Bestelling #${order.num} terugzetten naar Verzonden?`
                    : `Bestelling #${order.num} annuleren?`}
              </p>
              <div className="flex gap-2">
                <button onClick={() => setConfirmAction(null)} className="btn-ghost flex-1 py-2 text-xs">
                  Annuleren
                </button>
                <button
                  onClick={() => {
                    if (confirmAction === 'advance') onAdvance?.(order);
                    else if (confirmAction === 'revert') onRevert?.(order);
                    else onCancel?.(order);
                    setConfirmAction(null);
                  }}
                  className={`flex-1 px-2 py-2 text-xs font-semibold transition flex items-center justify-center ${confirmAction === 'advance' ? 'bg-emerald-600 hover:bg-emerald-500 text-ink' : 'bg-red-600 hover:bg-red-500 text-ink'}`}
                >
                  Bevestigen
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              {onPrint && (
                <button onClick={() => onPrint(order)} className="btn-ghost px-2.5 py-1.5 text-xs">Print</button>
              )}
              {onEdit && order.status === 'pending' && (
                <button onClick={() => onEdit(order)} className="btn-ghost px-2.5 py-1.5 text-xs">Aanpassen</button>
              )}
              {canRevert && (
                <button onClick={() => setConfirmAction('revert')} className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1">
                  <RotateCcw size={12} /> {revertLabel(order.status)}
                </button>
              )}
              {onCancel && (order.status === 'pending' || order.status === 'done') && (
                <button onClick={() => setConfirmAction('cancel')} className="btn-warn px-2.5 py-1.5 text-xs">Annuleren</button>
              )}
            </div>
          )}
          {!confirmAction && canAdvance && (
            <button
              onClick={handleAdvance}
              className={`${order.status === 'pending' ? 'btn-warn' : 'btn-primary'} w-full min-h-[48px] mt-2 px-4 py-3 text-base`}
            >
              {advanceLabel(order.status)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
