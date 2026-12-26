// Offline queue: orders created while offline are stored locally and
// synced to Supabase when connectivity returns. Each entry is a full
// order payload + the session id it belongs to.
import type { OrderItem } from './types';

const KEY = 'klj_pending_orders';

export interface PendingOrder {
  local_id: string;
  session_id: string;
  table_name: string;
  waiter: string;
  items: OrderItem[];
  total: number;
  vakjes: number;
  /** Waarde van een vakje op het moment van bestellen (nodig om offline bestellingen te splitsen). */
  vakje_value?: number;
  /** Barbestellingen zijn na synchronisatie meteen afgerond en gaan niet naar de keuken. */
  complete_on_sync?: boolean;
  note?: string | null;
  created_at: string;
}

export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : (error as { message?: string } | null)?.message ?? '';
  return /failed to fetch|networkerror|network error|load failed|fetch|timeout|offline|econn|connection/i.test(message);
}

export function loadPending(): PendingOrder[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}

export function savePending(list: PendingOrder[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function addPending(order: PendingOrder) {
  const list = loadPending().filter((old) => old.local_id !== order.local_id);
  list.push(order);
  savePending(list);
}

export function removePending(local_id: string) {
  savePending(loadPending().filter((o) => o.local_id !== local_id));
}
