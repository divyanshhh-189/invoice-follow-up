import { isValidDate } from './dates';
import { emit, onTabMessage, tellOtherTabs } from './events';
import type { Settings } from './types';

/** Kept in localStorage because it reads synchronously. Holds preferences only, never records. */
export const SETTINGS_KEY = 'invoice-follow-up.settings';
const DEFAULTS: Settings = { theme: 'paper', lockMinutes: 5, backupDays: 7, wording: 'en', shortcuts: true, alerts: false };
const MAX_LOCK_MINUTES = 240;
const MAX_BACKUP_DAYS = 365;

/** Used when the browser blocks localStorage, so a choice still lasts until the page closes. */
let fallback: Settings = DEFAULTS;

function clean(value: unknown): Settings {
  const { theme, lockMinutes, backupDays, backupSnoozedUntil, wording, shortcuts, alerts } = (value ?? {}) as Partial<Settings>;
  const minutesValid = typeof lockMinutes === 'number' && lockMinutes >= 1 && lockMinutes <= MAX_LOCK_MINUTES;
  const daysValid = Number.isInteger(backupDays) && backupDays! >= 0 && backupDays! <= MAX_BACKUP_DAYS;
  return {
    theme: theme === 'night' || theme === 'paper' ? theme : DEFAULTS.theme,
    lockMinutes: minutesValid ? lockMinutes : DEFAULTS.lockMinutes,
    backupDays: daysValid ? backupDays! : DEFAULTS.backupDays,
    wording: wording === 'hi' ? 'hi' : DEFAULTS.wording,
    shortcuts: typeof shortcuts === 'boolean' ? shortcuts : DEFAULTS.shortcuts,
    alerts: typeof alerts === 'boolean' ? alerts : DEFAULTS.alerts,
    ...(isValidDate(backupSnoozedUntil) && { backupSnoozedUntil }),
  };
}

export function getSettings(): Settings {
  let stored: string | null;
  try {
    stored = localStorage.getItem(SETTINGS_KEY);
  } catch {
    return { ...fallback };
  }
  try {
    return clean(JSON.parse(stored ?? 'null'));
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = clean({ ...getSettings(), ...patch });
  fallback = next;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch { /* The fallback holds it. */ }
  emit('settings');
  tellOtherTabs('settings');
  return next;
}

export function clearSettings(): void {
  fallback = DEFAULTS;
  try {
    localStorage.removeItem(SETTINGS_KEY);
  } catch { /* Nothing was stored. */ }
  emit('settings');
}

onTabMessage((message) => {
  if (message === 'settings') emit('settings', true);
});
