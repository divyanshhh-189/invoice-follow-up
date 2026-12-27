import { useCallback } from 'react';
import { undo, undoToken } from '../data';
import { useToast } from '../ui';
import { messageOf } from './messageOf';

/** Takes back one change and says how it went. */
export function useUndo() {
  const toast = useToast();
  return useCallback(async (token: string | undefined) => {
    try {
      const done = token !== undefined && await undo(token);
      toast(done ? 'Undone' : 'There is nothing left to undo.');
    } catch (error) {
      toast(messageOf(error, 'That could not be undone. Try again.'), { tone: 'error' });
    }
  }, [toast]);
}

/** Says that a change was saved, with a button that takes it back if that is possible. */
export function useUndoToast() {
  const toast = useToast();
  const takeBack = useUndo();
  return useCallback((text: string) => {
    const token = undoToken();
    toast(text, token ? { action: { label: 'Undo', onClick: () => void takeBack(token) } } : {});
  }, [toast, takeBack]);
}
