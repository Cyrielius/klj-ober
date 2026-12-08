import type { ReactNode } from 'react';
import type { Order } from '../lib/types';
import type { OrderGroup } from '../lib/utils';
import { stationLabel } from '../lib/utils';
import { Countdown } from './Countdown';

function PartBadge({ row }: { row: Order }) {
  const ready = row.status !== 'pending';
  const running = row.items
    .map((it) => (it.timer_ends_at && !it.timer_done ? it.timer_ends_at : null))
    .filter((x): x is string => !!x)
    .sort()[0];
  return (
    <span className={`badge text-[10px] ${ready ? 'bg-sky-500/15 text-hider-dark' : 'bg-amber-500/15 text-flag-dark'}`}>
      {row.station === 'food' ? '🍟' : '🥤'} {stationLabel(row.station)} {ready ? 'klaar ✓' : 'bezig'}
      {!ready && running && <Countdown endsAt={running} className="!text-[10px]" />}
    </span>
  );
}

/**
 * Omkadert de delen (drank + eten) van één bestelling zodat ze als één bestelling aanvoelen.
 * Heeft de bestelling maar één deel, dan verschijnt er geen kader.
 */
export function OrderGroupFrame({ group, children }: { group: OrderGroup; children: ReactNode }) {
  const live = group.rows.filter((r) => r.status !== 'cancelled');
  if (live.length < 2) return <>{children}</>;
  return (
    <div className="rounded-lg border border-violet-500/25 bg-violet-500/[0.04] p-1.5 flex flex-col gap-1.5">
      <div className="flex items-center gap-2 flex-wrap px-1 pt-0.5">
        <span className="text-xs font-bold text-ink font-mono">#{group.num}</span>
        <span className="text-[11px] text-ink">Tafel {group.table_name}</span>
        {live.map((r) => <PartBadge key={r.id} row={r} />)}
      </div>
      {children}
    </div>
  );
}
