import { useState, useEffect, useCallback } from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import {
  notificationsSupported, notificationPermission, requestNotificationPermission, showNotification,
  ensurePushSubscription, disablePush, pushConfigured, isIOS, isStandalone, type PushRole,
} from '../lib/notifications';
import { unlockAudio } from '../lib/utils';
import { useAlertPrefs, type AlertScreen } from '../lib/alerts';

interface Props {
  /** Welk scherm dit is: de keuze aan/uit wordt per scherm onthouden. */
  screen: AlertScreen;
  onChange?: (enabled: boolean) => void;
  compact?: boolean;
  /** Nodig voor meldingen bij uitgeschakeld scherm (Web Push). */
  sessionId?: string;
  role?: PushRole;
  name?: string;
  /** Voor keukens: enkel meldingen voor dit station (drank of eten). */
  station?: 'drink' | 'food';
}

/**
 * Schakelaar voor systeemmeldingen op dit toestel: aan én uit.
 * Aanzetten vraagt eenmalig toestemming; uitzetten zegt ook het pushabonnement op.
 */
export function NotificationBell({ screen, onChange, compact, sessionId, role, name, station }: Props) {
  const { notify, setNotify } = useAlertPrefs(screen);
  const [perm, setPerm] = useState<NotificationPermission>('default');
  const [supported] = useState(notificationsSupported());

  useEffect(() => { if (supported) setPerm(notificationPermission()); }, [supported]);

  const active = notify && perm === 'granted';

  // Aan: toestel bij elke start opnieuw registreren (abonnementen kunnen verlopen).
  // Let op: push niet automatisch opzeggen bij mount van een ander scherm zonder role/sessionId
  // (want de browser deelt één PushManager-abonnement over alle rollen op dit toestel).
  useEffect(() => {
    if (!supported) return;
    if (active && sessionId && role) void ensurePushSubscription(sessionId, role, name, station);
  }, [active, supported, sessionId, role, name, station]);

  const handleToggle = useCallback(async () => {
    if (!supported) {
      alert(
        isIOS() && !isStandalone()
          ? 'Op iPhone/iPad werken meldingen enkel vanaf het beginscherm: tik op Delen → "Zet op beginscherm", open de app vanaf dat icoon en tik dan opnieuw op de bel.'
          : 'Deze browser ondersteunt geen systeemmeldingen. Gebruik Chrome of Edge op gsm of desktop.',
      );
      return;
    }

    // Uitzetten
    if (active) {
      setNotify(false);
      await disablePush();
      onChange?.(false);
      return;
    }

    // Aanzetten
    if (perm === 'denied') {
      alert('Meldingen zijn geblokkeerd in je browser-instellingen. Sta meldingen toe voor deze site in de browser-instellingen en tik dan opnieuw op de bel.');
      return;
    }
    const result = perm === 'granted' ? 'granted' : await requestNotificationPermission();
    setPerm(result);
    if (result !== 'granted') return;
    unlockAudio();
    setNotify(true);
    const pushOk = sessionId && role ? await ensurePushSubscription(sessionId, role, name, station) : false;
    const bg = pushOk
      ? 'Ook met uitgeschakeld scherm: aan.'
      : sessionId && role
        ? (pushConfigured() ? 'Met uitgeschakeld scherm: nog niet actief op dit toestel.' : 'Met uitgeschakeld scherm: niet ingesteld op de server (zie PUSH-SETUP.md).')
        : 'Je krijgt meldingen zolang de app open staat.';
    await showNotification('KLJ Bestelsysteem', `Meldingen staan aan. ${bg}`, 'klj-test');
    onChange?.(true);
  }, [active, perm, supported, setNotify, onChange, sessionId, role, name, station]);

  if (!supported) {
    return (
      <button onClick={handleToggle} className="btn-ghost p-1.5 opacity-50" title="Geen ondersteuning voor meldingen">
        <BellOff size={16} />
      </button>
    );
  }

  const icon = active ? <BellRing size={16} className="text-seeker-dark" /> : perm === 'denied' ? <BellOff size={16} className="text-danger-dark" /> : <Bell size={16} className="text-ink" />;
  const title = active ? 'Meldingen aan — tik om uit te zetten' : perm === 'denied' ? 'Meldingen geblokkeerd in de browser' : 'Meldingen uit — tik om aan te zetten';

  if (compact) {
    return <button onClick={handleToggle} className="btn-ghost p-1.5" title={title} aria-label={title}>{icon}</button>;
  }
  return (
    <button onClick={handleToggle} className="btn-ghost px-2.5 py-1.5 text-xs flex items-center gap-1.5" title={title}>
      {icon}<span className="hidden sm:inline">{active ? 'Meldingen aan' : 'Meldingen uit'}</span>
    </button>
  );
}
