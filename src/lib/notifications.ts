/**
 * Meldingen voor host en keuken.
 *
 * 1) Lokale meldingen (Service Worker): als de app open is of op de achtergrond draait.
 * 2) Web Push: de server stuurt de melding, ook als het gsm-scherm uit staat of de app
 *    gesloten is. Dat vraagt een VAPID-sleutel + de edge function `send-push`
 *    (zie PUSH-SETUP.md).
 *
 * Op iPhone werken meldingen enkel als de site op het beginscherm staat (iOS 16.4+).
 */
import { supabase } from './supabase';

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();

export type PushRole = 'host' | 'kitchen' | 'waiter';

let swRegistration: ServiceWorkerRegistration | null = null;

export async function initNotifications(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
  } catch { /* SW niet kritisch */ }
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  if (swRegistration) return swRegistration;
  try {
    swRegistration = (await navigator.serviceWorker.getRegistration('/')) || (await navigator.serviceWorker.register('/sw.js'));
    // `ready` kan eindeloos blijven hangen als er geen worker is; daarom met time-out.
    await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 4000))]);
    return swRegistration;
  } catch {
    return null;
  }
}

export function notificationsSupported(): boolean {
  return typeof Notification !== 'undefined' && 'serviceWorker' in navigator;
}

export function pushSupported(): boolean {
  return notificationsSupported() && 'PushManager' in window;
}

export function pushConfigured(): boolean {
  return !!VAPID_PUBLIC_KEY;
}

export function isIOS(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function notificationPermission(): NotificationPermission {
  if (!notificationsSupported()) return 'denied';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!notificationsSupported()) return 'denied';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

/**
 * Toon een systeemmelding. Gebruikt altijd de Service Worker (Android Chrome staat
 * `new Notification()` niet toe), met een directe Notification als laatste redmiddel.
 */
export async function showNotification(title: string, body: string, tag?: string): Promise<void> {
  if (!notificationsSupported()) return;
  if (Notification.permission !== 'granted') return;
  const options: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body,
    tag: tag || 'klj-order',
    renotify: true,
    icon: '/favicon-192x192.png',
    badge: '/favicon-96x96.png',
    vibrate: [250, 120, 250, 120, 250],
    data: { url: location.origin },
  };
  try {
    const reg = await getRegistration();
    if (reg) {
      await reg.showNotification(title, options);
      return;
    }
  } catch { /* probeer fallback */ }
  try { new Notification(title, options); } catch { /* ignore */ }
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * Registreer dit toestel voor pushmeldingen van deze sessie.
 * Geeft true terug als het toestel nu bij de server geregistreerd staat.
 */
export async function ensurePushSubscription(sessionId: string, role: PushRole, name?: string, station?: 'drink' | 'food'): Promise<boolean> {
  if (!pushSupported() || !VAPID_PUBLIC_KEY || Notification.permission !== 'granted') return false;
  try {
    const reg = await getRegistration();
    if (!reg) return false;
    const key = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
    const { error } = await supabase.from('klj_push_subscriptions').upsert(
      {
        session_id: sessionId,
        role,
        name: name || null,
        station: role === 'kitchen' ? station ?? null : null,
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        user_agent: navigator.userAgent.slice(0, 200),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'endpoint' },
    );
    return !error;
  } catch {
    // Bijv. abonnement met andere sleutel: opruimen zodat de volgende poging schoon start.
    try { await (await getRegistration())?.pushManager.getSubscription().then((s) => s?.unsubscribe()); } catch { /* ignore */ }
    return false;
  }
}

/**
 * Zet pushmeldingen uit voor dit toestel: het abonnement wordt opgezegd en bij de server
 * verwijderd, zodat er niets meer binnenkomt (ook niet met uitgeschakeld scherm).
 */
export async function disablePush(): Promise<void> {
  try {
    const reg = await getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => {});
    await supabase.from('klj_push_subscriptions').delete().eq('endpoint', endpoint);
  } catch { /* ignore */ }
}
