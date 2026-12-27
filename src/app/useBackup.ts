import { useState } from 'react';
import { exportBackup, todayLocal } from '../data';
import { useToast } from '../ui';
import { downloadFile } from './files';
import { messageOf } from './messageOf';

/** Saves an encrypted backup to the user's downloads and says how it went. */
export function useBackup() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      downloadFile(await exportBackup(), `invoice-follow-up-backup-${todayLocal()}.json`);
      toast('Encrypted backup handed to your browser to save. Keep a copy off this device');
    } catch (error) {
      toast(messageOf(error, 'The backup could not be made. Try again.'), { tone: 'error' });
    }
    setBusy(false);
  };
  return { busy, save };
}
