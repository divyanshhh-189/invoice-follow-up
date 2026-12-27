import { useMemo } from 'react';
import { downloadFile } from '../../app/files';
import { formatMoney, type Business, type Invoice } from '../../data';
import { Button, useToast } from '../../ui';
import { qrPath, upiLink } from './upi';
import './upi.css';

/** Blank squares scanners need around a code. */
const QUIET = 4;

/** Always black on white, whatever the theme: scanners need the contrast. */
export function UpiImage({ business, amountMinor, number }: { business: Business; amountMinor: number; number: string }) {
  const { size, path } = useMemo(() => qrPath(upiLink({ upiId: business.upiId, name: business.name, amountMinor, number })), [business.upiId, business.name, amountMinor, number]);
  return (
    <svg className="upi__code" role="img" aria-label={`UPI QR code to pay ${formatMoney(amountMinor, 'INR')}`} viewBox={`${-QUIET} ${-QUIET} ${size + QUIET * 2} ${size + QUIET * 2}`} shapeRendering="crispEdges">
      <path d={`M${-QUIET} ${-QUIET}h${size + QUIET * 2}v${size + QUIET * 2}h-${size + QUIET * 2}z`} fill="#fff" /><path d={path} fill="#000" />
    </svg>
  );
}

export function UpiCode({ invoice, business, amountMinor }: { invoice: Invoice; business: Business; amountMinor: number }) {
  const toast = useToast();
  const save = () => {
    const { size, path } = qrPath(upiLink({ upiId: business.upiId, name: business.name, amountMinor, number: invoice.number }));
    const scale = 12;
    const canvas = document.createElement('canvas');
    canvas.width = (size + QUIET * 2) * scale;
    canvas.height = canvas.width;
    const pen = canvas.getContext('2d');
    if (!pen) return;
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = '#000';
    pen.setTransform(scale, 0, 0, scale, QUIET * scale, QUIET * scale);
    pen.fill(new Path2D(path));
    canvas.toBlob((blob) => {
      if (!blob) { toast('The picture could not be made. Try again.', { tone: 'error' }); return; }
      downloadFile(blob, 'upi-qr.png');
      toast('QR picture handed to your browser to save. It is not encrypted');
    }, 'image/png');
  };
  return (
    <section className="upi" aria-labelledby="upi-title">
      <UpiImage business={business} amountMinor={amountMinor} number={invoice.number} />
      <div>
        <h2 id="upi-title">Pay by UPI</h2>
        <p>Scanning this fills in <strong className="num">{formatMoney(amountMinor, 'INR')}</strong> to <span className="wrap">{business.upiId}</span>.</p>
        <p className="small muted">The app can’t see whether it was paid. Record the payment once it reaches your account.</p>
        <Button small icon="download" onClick={save}>Save as a picture</Button>
      </div>
    </section>
  );
}
