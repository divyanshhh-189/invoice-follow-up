import { getSettings, subscribe, todayLocal } from '../data';

/**
 * Desktop alerts while the app is open, locked or not. To work while locked this keeps follow-up dates, and only
 * the dates, in memory. The alert gives a count and no names, as the system may keep a history of alerts.
 */
let dates: string[] = [];
let alertedOn: string | undefined;

/** How many follow-ups to mention: none twice in one day. */
export function dueForAlert(followUps: string[], today: string, lastAlert: string | undefined): number {
  return lastAlert === today ? 0 : followUps.filter((date) => date <= today).length;
}

export const alertsSupported = (): boolean => typeof Notification !== 'undefined';
export const alertsAllowed = (): boolean => alertsSupported() && Notification.permission === 'granted';

/** Call from a click: the browser asks the user. */
export async function askForAlerts(): Promise<boolean> {
  return alertsSupported() && await Notification.requestPermission() === 'granted';
}

export function noteFollowUps(next: string[]): void {
  dates = next;
}

function check(): void {
  const today = todayLocal();
  const count = dueForAlert(dates, today, alertedOn);
  if (!count || !document.hidden || !getSettings().alerts || !alertsAllowed()) return;
  alertedOn = today;
  const alert = new Notification('Invoice Follow-Up', {
    body: `${count} ${count === 1 ? 'invoice needs' : 'invoices need'} you today.`, tag: 'follow-ups', icon: '/icon-192.png',
  });
  alert.onclick = () => { window.focus(); alert.close(); };
}

let running = false;

/** Looks every minute, on after a lock, and only speaks up while the app is out of sight. */
export function startAlerts(): void {
  if (running) return;
  running = true;
  window.setInterval(check, 60_000);
  subscribe(({ type, loggedOut }) => { if (type === 'lock' && loggedOut) dates = []; });
}
