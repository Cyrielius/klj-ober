import { supabase } from './supabase';

let pending: Promise<void> | null = null;

/**
 * Make sure this device has an identity before it talks to the database.
 * A returning device reuses its stored anonymous session; a new one gets a
 * fresh anonymous user. Without this, every table is unreadable (RLS).
 */
export function ensureAuth(): Promise<void> {
  if (!pending) {
    pending = (async () => {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (data.session) return;
      const { error: signInError } = await supabase.auth.signInAnonymously();
      if (signInError) throw signInError;
    })().catch((error) => {
      pending = null;
      throw error;
    });
  }
  return pending;
}
