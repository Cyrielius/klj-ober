import { Moon, Sun } from 'lucide-react';
import { useThemePreference, type ThemeName } from '../lib/theme';

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, toggleTheme } = useThemePreference();
  const Icon = theme === 'light' ? Moon : Sun;
  const label = theme === 'light' ? 'Donker thema aanzetten' : 'Licht thema aanzetten';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`btn-ghost theme-toggle ${compact ? 'theme-toggle-compact' : 'px-2.5 py-1.5 text-xs'}`}
      aria-label={label}
      title={label}
    >
      <Icon size={compact ? 17 : 15} aria-hidden="true" />
      {!compact && <span>{theme === 'light' ? 'Donker' : 'Licht'}</span>}
    </button>
  );
}

export function ThemePicker({ className = '', hideLabelsOnMobile = false }: { className?: string; hideLabelsOnMobile?: boolean }) {
  const { theme, setTheme } = useThemePreference();
  const options: { value: ThemeName; label: string; Icon: typeof Sun }[] = [
    { value: 'light', label: 'Licht', Icon: Sun },
    { value: 'dark', label: 'Donker', Icon: Moon },
  ];

  return (
    <div className={`theme-picker flex items-center gap-1.5 ${className}`} role="group" aria-label="Kies kleurthema">
      {options.map(({ value, label, Icon }) => (
        <button
          type="button"
          key={value}
          onClick={() => setTheme(value)}
          aria-pressed={theme === value}
          aria-label={`${label} thema`}
          title={`${label} thema`}
          className={`btn min-h-[44px] min-w-[44px] px-3 py-2 text-sm ${theme === value ? 'btn-primary' : 'btn-ghost'}`}
        >
          <Icon size={16} aria-hidden="true" />
          <span className={hideLabelsOnMobile ? 'hidden sm:inline' : undefined}>{label}</span>
        </button>
      ))}
    </div>
  );
}
