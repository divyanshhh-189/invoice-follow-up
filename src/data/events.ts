import type { DataEvent } from './types';

const listeners = new Set<(event: DataEvent) => void>();

export function subscribe(listener: (event: DataEvent) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function emit(type: DataEvent['type'], external = false, loggedOut = false): void {
  const event: DataEvent = { type, external, ...(loggedOut && { loggedOut }) };
  for (const listener of [...listeners]) listener(event);
}

/**
 * What tabs tell each other. Never any invoice data, nor an account's name.
 * `vault`: the key changed or the vault is gone. `accounts`: the list of accounts changed.
 */
export type TabMessage = 'data' | 'lock' | 'logout' | 'vault' | 'accounts' | 'settings';
interface Envelope { message: TabMessage; account?: string; }

const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('invoice-follow-up');

/** Without an account, it concerns them all. */
export function tellOtherTabs(message: TabMessage, account?: string): void {
  channel?.postMessage({ message, account } satisfies Envelope);
}

export function onTabMessage(handler: (message: TabMessage, account?: string) => void): void {
  channel?.addEventListener('message', (event: MessageEvent<Envelope>) => handler(event.data.message, event.data.account));
}
