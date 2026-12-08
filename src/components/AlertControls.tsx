import { Volume2, VolumeX } from 'lucide-react';
import { NotificationBell } from './NotificationBell';
import { useAlertPrefs, useAudioBlocked, type AlertScreen } from '../lib/alerts';
import { unlockAudio, playNotificationSound } from '../lib/utils';
import type { PushRole } from '../lib/notifications';

interface Props {
  screen: AlertScreen;
  sessionId?: string;
  role?: PushRole;
  name?: string;
  station?: 'drink' | 'food';
  onMessage?: (text: string) => void;
}

/** Twee schakelaars voor dit scherm: geluid aan/uit en meldingen aan/uit. */
export function AlertControls({ screen, sessionId, role, name, station, onMessage }: Props) {
  const { sound, toggleSound } = useAlertPrefs(screen);
  return (
    <>
      <NotificationBell
        compact
        screen={screen}
        sessionId={sessionId}
        role={role}
        name={name}
        station={station}
        onChange={(on) => onMessage?.(on ? 'Meldingen aan' : 'Meldingen uit')}
      />
      <button
        onClick={() => { toggleSound(); onMessage?.(sound ? 'Geluid uit' : 'Geluid aan'); }}
        className="btn-ghost p-1.5"
        title={sound ? 'Geluid aan — tik om uit te zetten' : 'Geluid uit — tik om aan te zetten'}
        aria-label={sound ? 'Geluid uitzetten' : 'Geluid aanzetten'}
      >
        {sound ? <Volume2 size={16} className="text-seeker-dark" /> : <VolumeX size={16} className="text-ink" />}
      </button>
    </>
  );
}

/**
 * Waarschuwingsbalk als geluid aan staat, maar de browser het nog niet laat spelen
 * (gebeurt na een herlaadbeurt of automatisch inloggen: eerst moet er één keer getikt worden).
 */
export function AudioBlockedBanner({ screen }: { screen: AlertScreen }) {
  const blocked = useAudioBlocked(screen);
  if (!blocked) return null;
  return (
    <button
      onClick={() => { unlockAudio(); void playNotificationSound('beep'); }}
      className="w-full bg-amber-500/20 border-b border-amber-500/40 text-flag-dark text-sm font-semibold px-3 py-2.5 flex items-center justify-center gap-2 animate-pulse"
    >
      <VolumeX size={16} /> Geluid is nog geblokkeerd door de browser — tik hier om het te activeren
    </button>
  );
}
