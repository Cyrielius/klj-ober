import { useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { supabase } from './supabase';
import { preloadSound } from './utils';
import type { Session } from './types';

/**
 * Houdt de sessie-instellingen (geluid, timers, workflow, logo, ...) live bij.
 * Zonder dit lezen obers en keuken de sessie maar één keer bij het inloggen,
 * waardoor een nieuw geluid pas na herladen werkt.
 *
 * - Realtime UPDATE op klj_sessions
 * - Extra reload bij (her)verbinden, terugkeren naar de app, weer online en elke 30 s
 * - Laadt een eigen geluid meteen vooraf, zodat het direct speelt
 */
export function useLiveSession(initial: Session): [Session, Dispatch<SetStateAction<Session>>] {
  const [session, setSession] = useState<Session>(initial);

  useEffect(() => {
    let alive = true;
    const apply = (row: Partial<Session>) => { if (alive) setSession((s) => ({ ...s, ...row })); };

    const reload = async () => {
      try {
        const { data } = await supabase.from('klj_sessions').select('*').eq('id', initial.id).maybeSingle();
        if (data) apply(data as Session);
      } catch { /* ignore */ }
    };

    const channel = supabase
      .channel(`klj-live-session-${initial.id}-${Math.random().toString(36).slice(2, 8)}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'klj_sessions', filter: `id=eq.${initial.id}` },
        (payload) => apply(payload.new as Session),
      )
      .subscribe((status: string) => { if (status === 'SUBSCRIBED') void reload(); });

    const onVisible = () => { if (document.visibilityState === 'visible') void reload(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', reload);
    const poll = window.setInterval(reload, 30000);

    return () => {
      alive = false;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', reload);
      try { void supabase.removeChannel(channel); } catch { /* ignore */ }
    };
  }, [initial.id]);

  useEffect(() => {
    if (session.sound_type === 'custom' && session.sound_url) void preloadSound(session.sound_url);
  }, [session.sound_type, session.sound_url]);

  useEffect(() => {
    if (session.timer_sound_type === 'custom' && session.timer_sound_url) void preloadSound(session.timer_sound_url);
  }, [session.timer_sound_type, session.timer_sound_url]);

  useEffect(() => {
    if (session.food_sound_type === 'custom' && session.food_sound_url) void preloadSound(session.food_sound_url);
  }, [session.food_sound_type, session.food_sound_url]);

  return [session, setSession];
}
