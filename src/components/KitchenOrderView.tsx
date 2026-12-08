import { useState } from 'react';
import { ArrowLeft, X, CircleCheck as CheckCircle2, TriangleAlert as AlertTriangle, Clock, User, Printer, RotateCcw, Users, UserPlus } from 'lucide-react';
import type { Order } from '../lib/types';
import { fmtEUR } from '../lib/utils';

interface Props {
  order: Order;
  workerName: string;
  workerSessionId: string;
  vakjeValue: number;
  claimedByOther: string | null;
  onClose: () => void;
  onTakeover: () => void;
  onConfirmReady: () => Promise<void>;
  onReprint: () => void;
  onRevert?: () => void;
  onRequestJoin?: () => void;
  onAcceptJoin?: (workerName: string) => void;
  onDeclineJoin?: () => void;
}

export function KitchenOrderView({ order, workerName, workerSessionId, vakjeValue, claimedByOther, onClose, onTakeover, onConfirmReady, onReprint, onRevert, onRequestJoin, onAcceptJoin, onDeclineJoin }: Props) {
  const [busy, setBusy] = useState(false);

  const needsTakeover = !!claimedByOther;
  const isMine = !claimedByOther && order.kitchen_claimed_by === workerName;
  const hasJoinRequest = !!order.join_request_by && isMine;
  const hasJoined = (order.kitchen_joined_by || []).length > 0;
  const iHaveJoined = (order.kitchen_joined_by || []).includes(workerName);
  const iRequestedJoin = order.join_request_session_id === workerSessionId;

  // Eén klik op "Klaar" = meteen afgerond, geen bevestigingsvenster
  async function handleReadyClick() {
    setBusy(true);
    await onConfirmReady();
    setBusy(false);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-paper flex flex-col animate-pop">
      {/* Header */}
      <div className="bg-white border-b border-wash px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onClose} className="btn-ghost p-2 shrink-0"><ArrowLeft size={22} /></button>
          <div className="flex items-baseline gap-3 min-w-0">
            <span className="label uppercase tracking-wider shrink-0">Tafel</span>
            <span className="text-3xl font-black text-ink font-mono truncate">{order.table_name}</span>
            <span className="text-ink">·</span>
            <span className="text-xl font-bold text-ink font-mono">#{order.num}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {needsTakeover && (
            <span className="badge bg-amber-500/15 text-flag-dark text-sm"><User size={14} /> Bezig: {claimedByOther}</span>
          )}
          {isMine && (
            <span className="badge bg-sky-500/15 text-hider-dark text-sm"><User size={14} /> Bezig: jij</span>
          )}
          {hasJoined && (
            <span className="badge bg-violet-500/15 text-violet-dark text-sm"><Users size={14} /> {order.kitchen_joined_by!.join(', ')}</span>
          )}
          {order.status === 'done' && <span className="badge bg-sky-500/15 text-hider-dark text-sm">Klaar</span>}
          {order.status === 'completed' && <span className="badge bg-wash text-ink text-sm">Afgerond</span>}
          {onRevert && (order.status === 'done' || order.status === 'completed') && (
            <button onClick={onRevert} className="btn-ghost p-2" title="Terug naar vorige stap"><RotateCcw size={18} /></button>
          )}
          <button onClick={onReprint} className="btn-ghost p-2" title="Bon opnieuw printen"><Printer size={18} /></button>
          <button onClick={onClose} className="btn-ghost p-2"><X size={20} /></button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5 sm:p-8">
        <div className="max-w-2xl mx-auto">
          {/* Meta */}
          <div className="flex flex-wrap items-center gap-4 mb-6 text-sm text-ink">
            <span className="flex items-center gap-1.5"><User size={16} /> Ober: <strong className="text-ink">{order.waiter}</strong></span>
            <span className="flex items-center gap-1.5"><Clock size={16} /> {new Date(order.created_at).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })}</span>
            {order.vakjes > 0 && <span className="badge bg-wash text-ink">{order.vakjes} vakjes</span>}
          </div>

          {order.note && (
            <div className="mb-6 px-4 py-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-flag-dark text-base font-semibold">
              Opmerking: {order.note}
            </div>
          )}

          {/* Join request banner (for claimer) */}
          {hasJoinRequest && (
            <div className="mb-6 card border-violet-500/30 p-6 flex items-center justify-between gap-4 flex-wrap animate-pop">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-violet-500/15 text-violet-dark flex items-center justify-center shrink-0 animate-pulse"><UserPlus size={20} /></div>
                <div>
                  <p className="font-bold text-violet-dark text-lg">{order.join_request_by} wil meedoen</p>
                  <p className="text-ink text-sm">Laat deze medewerker meestappen met deze bestelling?</p>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => onDeclineJoin?.()} className="btn-ghost px-4 py-2.5 text-sm">Weigeren</button>
                <button onClick={() => onAcceptJoin?.(order.join_request_by!)} className="btn-primary px-5 py-2.5 text-sm">Toelaten</button>
              </div>
            </div>
          )}

          {/* Takeover warning */}
          {needsTakeover && (
            <div className="mb-6 card border-amber-500/30 p-6 flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-amber-500/15 text-flag-dark flex items-center justify-center shrink-0"><AlertTriangle size={20} /></div>
                <div>
                  <p className="font-bold text-flag-dark text-lg">{claimedByOther} is momenteel bezig met deze bestelling.</p>
                  <p className="text-ink text-sm">Ben je zeker dat je deze bestelling wilt overnemen?</p>
                </div>
              </div>
              <button onClick={onTakeover} className="btn-warn px-5 py-2.5 text-sm">Overnemen</button>
            </div>
          )}

          {/* Items */}
          <div className="card divide-y divide-white/[0.06] overflow-hidden">
            {order.items.map((it, i) => (
              <div key={i} className="p-5 sm:p-6">
                <div className="flex items-baseline gap-4">
                  <span className="text-4xl font-black text-ink font-mono w-16 shrink-0">{it.qty}×</span>
                  <span className="text-2xl font-bold text-ink">{it.name}</span>
                </div>
                {it.note && (
                  <div className="mt-3 ml-20 px-4 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-flag-dark font-bold text-base">
                    &gt;&gt; {it.note}
                  </div>
                )}
              </div>
            ))}
          </div>

          {order.items.length === 0 && (
            <p className="text-center text-ink py-12">Geen items in deze bestelling.</p>
          )}
        </div>
      </div>

      {/* Footer actie-balk */}
      <div className="bg-white border-t border-wash px-4 py-4">
        <div className="max-w-2xl mx-auto flex flex-col sm:flex-row items-center gap-3">
          <p className="text-xs text-ink flex-1 text-center sm:text-left">
            Klik 1 keer op "Klaar" om direct af te ronden.
          </p>
          {needsTakeover ? (
            <div className="flex gap-2 w-full sm:w-auto">
              {onRequestJoin && !iHaveJoined && !iRequestedJoin && (
                <button onClick={() => onRequestJoin()} className="btn-ghost px-5 py-3.5 text-base font-semibold flex items-center gap-2">
                  <UserPlus size={20} /> Meedoen
                </button>
              )}
              {iRequestedJoin && (
                <span className="badge bg-violet-500/15 text-violet-dark px-4 py-3 text-sm flex items-center gap-2"><UserPlus size={16} /> Wachten op goedkeuring</span>
              )}
              {iHaveJoined && (
                <span className="badge bg-emerald-500/15 text-seeker-dark px-4 py-3 text-sm flex items-center gap-2"><Users size={16} /> Je doet mee</span>
              )}
              <button onClick={onTakeover} className="btn-warn px-6 py-3.5 text-base font-semibold">Overnemen</button>
            </div>
          ) : order.status === 'done' || order.status === 'completed' ? (
            <button disabled className="btn-sky px-6 py-3.5 text-base font-semibold opacity-60 w-full sm:w-auto"><CheckCircle2 size={20} /> Klaar bevestigd</button>
          ) : (
            <button
              onClick={handleReadyClick}
              disabled={busy}
              className="btn-primary px-6 py-3.5 text-base font-semibold w-full sm:w-auto min-w-[180px]"
            >
              <CheckCircle2 size={20} /> {busy ? 'Verwerken...' : 'Klaar'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
