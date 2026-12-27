import qrcode from 'qrcode-generator';
import { toAmountText, type Business, type Invoice } from '../../data';

interface UpiPayment { upiId: string; name: string; amountMinor: number; number: string; }

/** The payment address UPI apps read from a QR code. It is only drawn, never opened or stored. */
export function upiLink({ upiId, name, amountMinor, number }: UpiPayment): string {
  const note = `Invoice ${number}`.slice(0, 50);
  return `upi://pay?pa=${encodeURIComponent(upiId.trim()).replace('%40', '@')}&pn=${encodeURIComponent(name.trim())}`
    + `&am=${toAmountText(amountMinor, 'INR')}&cu=INR&tn=${encodeURIComponent(note)}`;
}

/** UPI pays only in rupees, and needs an ID and a name to pay to. */
export const canPayByUpi = (invoice: Invoice, business: Business | undefined, balance: number): business is Business => (
  invoice.currency === 'INR' && balance > 0 && Boolean(business?.upiId && business.name)
);

/** One square per dark module, in a grid of `size`. */
export function qrPath(text: string): { size: number; path: string } {
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const size = code.getModuleCount();
  let path = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = x;
      while (x < size && code.isDark(y, x)) x++;
      if (x > from) path += `M${from} ${y}h${x - from}v1h-${x - from}z`;
    }
  }
  return { size, path };
}
