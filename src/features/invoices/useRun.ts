import { useCallback } from 'react';
import { messageOf } from '../../app/messageOf';
import { undoToken } from '../../data';
import { useUndoToast } from '../../app/useUndo';
import { useToast } from '../../ui';

/** Runs a change to the records, then says how it went and offers to take it back. Resolves to true when it worked. */
export function useRun() {
  const toast = useToast();
  const toastWithUndo = useUndoToast();
  return useCallback(async (change: () => Promise<unknown>, done?: string): Promise<boolean> => {
    const before = undoToken();
    try {
      await change();
      // Without a new change, such as after an export, Undo would take back something older.
      if (done) (undoToken() === before ? toast : toastWithUndo)(done);
      return true;
    } catch (error) {
      toast(messageOf(error, 'That change could not be saved. Try again.'), { tone: 'error' });
      return false;
    }
  }, [toast, toastWithUndo]);
}
