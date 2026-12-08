/**
 * Geluid en meldingen per scherm (host, keuken drank, keuken eten, ober).
 * Elk scherm onthoudt op dit toestel zelf of geluid en/of meldingen aan staan.
 */
import { useCallback, useEffect, useState } from 'react';
import type { SoundType } from './types';
import { playNotificationSound, isAudioUnlocked, unlockAudio } from './utils';
import { showNotification, notificationsSupported, notificationPermission } from './notifications';

export type AlertScreen = 'host' | 'kitchen-drink' | 'kitchen-food' | 'waiter';

interface Prefs { sound: boolean; notify: boolean }

const LS_KEY = 'klj_alert_prefs_v1';
const EVENT = 'klj-alert-prefs-changed';

function readAll(): Partial<Record<AlertScreen, Partial<Prefs>>> {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch { return {}; }
}

export function getAlertPrefs(screen: AlertScreen): Prefs {
  const stored = readAll()[screen] ?? {};
  return {
    sound: stored.sound ?? true,
    // Eerder al toestemming gegeven? Dan staan meldingen standaard aan, anders uit.
    notify: stored.notify ?? (notificationsSupported() && notificationPermission() === 'granted'),
  };
}

export function setAlertPref(screen: AlertScreen, key: keyof Prefs, value: boolean) {
  const all = readAll();
  all[screen] = { ...(all[screen] ?? {}), [key]: value };
  try { localStorage.setItem(LS_KEY, JSON.stringify(all)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Voorkeuren van dit scherm; ververst automatisch als ze ergens in de app veranderen. */
export function useAlertPrefs(screen: AlertScreen) {
  const [prefs, setPrefs] = useState<Prefs>(() => getAlertPrefs(screen));
  useEffect(() => {
    const sync = () => setPrefs(getAlertPrefs(screen));
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, [screen]);
  const setSound = useCallback((v: boolean) => { if (v) unlockAudio(); setAlertPref(screen, 'sound', v); }, [screen]);
  const setNotify = useCallback((v: boolean) => setAlertPref(screen, 'notify', v), [screen]);
  const toggleSound = useCallback(() => setSound(!getAlertPrefs(screen).sound), [screen, setSound]);
  return { ...prefs, setSound, setNotify, toggleSound };
}

/** Speelt het geluid enkel als geluid voor dit scherm aan staat. */
export function alertSound(screen: AlertScreen, type?: SoundType | null, url?: string | null) {
  if (!getAlertPrefs(screen).sound) return;
  void playNotificationSound(type ?? 'beep', url);
}

/** Toont een systeemmelding enkel als meldingen voor dit scherm aan staan. */
export function alertNotify(screen: AlertScreen, title: string, body: string, tag?: string) {
  if (!getAlertPrefs(screen).notify) return;
  void showNotification(title, body, tag);
}

/** True als geluid aan staat maar de browser het nog niet laat spelen (er moet eerst iets aangetikt worden). */
export function useAudioBlocked(screen: AlertScreen): boolean {
  const { sound } = useAlertPrefs(screen);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!sound) { setBlocked(false); return; }
    const check = () => {
      if (!isAudioUnlocked()) unlockAudio(); // lukt zonder tik meestal niet, maar kost niets
      setBlocked(!isAudioUnlocked());
    };
    check();
    const t = window.setInterval(check, 2000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, [sound]);
  return sound && blocked;
}
