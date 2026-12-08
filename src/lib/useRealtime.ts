import { useEffect, useRef, useCallback } from 'react';
import { supabase } from './supabase';

/**
 * Realtime subscription hook met automatische reconnect.
 *
 * - Subscribeert op klj_orders, klj_products, klj_sessions, klj_kitchen_sessions
 *   en klj_print_queue (gefilterd op session_id).
 * - Roept `onChange` bij elke relevante wijziging.
 * - Roept `onPrintJob` bij een nieuwe rij in klj_print_queue.
 * - Trackt de realtime verbindingstoestand en geeft die door via `onStatusChange`.
 * - Bij tijdelijke verbindingsverlies wordt de channel automatisch hersteld
 *   door Supabase, maar wij forceren een extra refresh bij reconnect.
 */
export function useRealtime(
  sessionId: string,
  onChange: () => void,
  onPrintJob: () => void,
  onStatusChange?: (status: 'connected' | 'disconnected' | 'reconnecting') => void,
) {
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const onChangeRef = useRef(onChange);
  const onPrintJobRef = useRef(onPrintJob);
  const onStatusChangeRef = useRef(onStatusChange);

  // Hou laatste callbacks bij zonder re-subscribe
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { onPrintJobRef.current = onPrintJob; }, [onPrintJob]);
  useEffect(() => { onStatusChangeRef.current = onStatusChange; }, [onStatusChange]);

  const stableRefresh = useCallback(() => {
    try { onChangeRef.current(); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const ch = supabase
      .channel(`klj-realtime-${sessionId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'klj_orders', filter: `session_id=eq.${sessionId}` }, stableRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'klj_products', filter: `session_id=eq.${sessionId}` }, stableRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'klj_sessions', filter: `id=eq.${sessionId}` }, stableRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'klj_kitchen_sessions', filter: `session_id=eq.${sessionId}` }, stableRefresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'klj_print_queue', filter: `session_id=eq.${sessionId}` }, () => {
        try { onPrintJobRef.current(); } catch { /* ignore */ }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'klj_boxes', filter: `session_id=eq.${sessionId}` }, stableRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'klj_box_items' }, stableRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'klj_kitchen_workers', filter: `session_id=eq.${sessionId}` }, stableRefresh)
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          onStatusChangeRef.current?.('connected');
          // Forceer een refresh bij (re)connect — kan state gemist hebben
          stableRefresh();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          onStatusChangeRef.current?.('reconnecting');
        } else if (status === 'CLOSED') {
          onStatusChangeRef.current?.('disconnected');
        }
      });

    channelRef.current = ch;

    return () => {
      try { ch.unsubscribe(); } catch { /* ignore */ }
      channelRef.current = null;
    };
  }, [sessionId, stableRefresh]);

  return channelRef;
}
