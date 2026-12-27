import { useEffect, useState } from 'react';
import { currentAccountId, listAccounts, subscribe, type Account } from '../data';

/** The accounts on this device, kept fresh when this or another tab changes them. Undefined until first read. */
export function useAccounts(): { accounts: Account[] | undefined; current: Account | undefined } {
  const [accounts, setAccounts] = useState<Account[]>();
  useEffect(() => {
    let latest = 0;
    const read = async () => {
      const mine = ++latest;
      // On failure the last list stays. The action the user takes next reports the problem.
      const next = await listAccounts().catch(() => undefined);
      if (next && mine === latest) setAccounts(next);
    };
    void read();
    const stop = subscribe((event) => { if (event.type === 'accounts') void read(); });
    return () => { latest = Infinity; stop(); };
  }, []);
  const open = currentAccountId();
  return { accounts, current: accounts?.find(({ id }) => id === open) };
}
