import { addDays, daysBetween, localDateOf } from './dates';
import type { BackupStatus, Invoice, Settings } from './types';

/** True when it is time to suggest a backup. Samples alone are not worth one. */
export function backupDue(status: BackupStatus, invoices: Invoice[], settings: Settings, today: string): boolean {
  const { backupDays, backupSnoozedUntil } = settings;
  if (backupDays === 0 || !status.changed || (backupSnoozedUntil && today < backupSnoozedUntil)) return false;
  const added = invoices.filter((invoice) => !invoice.isSample).map((invoice) => localDateOf(invoice.createdAt)).sort();
  if (!added[0]) return false;
  if (!status.lastAt) return today >= addDays(added[0], 1);
  return daysBetween(localDateOf(status.lastAt), today) >= backupDays;
}
