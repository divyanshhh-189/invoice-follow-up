import { STATES, type TaxParty } from '../../data';
import './print.css';

/** The user's own business at the top of a printed page. */
export function Letterhead({ business, title }: { business?: Pick<TaxParty, 'name' | 'address' | 'gstin' | 'stateCode'>; title: string }) {
  return (
    <header className="doc__head">
      <div>
        {business?.name && <p className="doc__name">{business.name}</p>}
        <p className="doc__lines">{business?.address}</p>
        {business?.stateCode && <p>State: {STATES[business.stateCode]} ({business.stateCode})</p>}
        {business?.gstin && <p>GSTIN {business.gstin}</p>}
      </div>
      <h2>{title}</h2>
    </header>
  );
}
