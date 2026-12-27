import { useState } from 'react';
import { CreateAccount } from './CreateAccount';
import { Login, type Left } from './Login';

/** What stands between the page and the records once this device has an account. */
export function Gate({ left }: { left: Left | null }) {
  const [creating, setCreating] = useState(false);
  return creating
    ? <CreateAccount onCancel={() => setCreating(false)} />
    : <Login left={left} onCreate={() => setCreating(true)} />;
}
