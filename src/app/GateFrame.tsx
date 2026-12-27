import type { ReactNode } from 'react';
import { ThemeSwitch } from './ThemeSwitch';

/** The closed cover: what you see before the records are open. */
export function GateFrame({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="gate">
      <header className="gate__top"><Brand /><ThemeSwitch /></header>
      <main className={aside ? 'gate__sheet' : 'gate__sheet gate__sheet--single'}>
        {aside && <div className="gate__aside">{aside}</div>}
        <div className="gate__form">{children}</div>
      </main>
    </div>
  );
}

export function Brand() {
  return <p className="brand"><img src="/icon.svg" alt="" width="24" height="24" />Invoice Follow-Up</p>;
}
