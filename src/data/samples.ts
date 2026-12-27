import { addDays, todayLocal } from './dates';
import { formatMoney } from './money';
import type { Activity, ActivityKind, Invoice } from './types';

type Entry = [daysFromToday: number, kind: ActivityKind, text: string];
type Sample = Pick<Invoice, 'customerName' | 'number' | 'amountMinor' | 'currency' | 'notes'> & {
  email?: string;
  phone?: string;
  payments?: [daysFromToday: number, receivedMinor: number, tdsMinor: number, note: string][];
  issued: number;
  due: number;
  status?: 'draft' | 'paid';
  paid?: number;
  followUp?: number;
  log?: Entry[];
};

/** The bank, UPI and GST details are deliberately impossible, so nobody can pay a stranger by mistake. */
const PAYMENT = [
  'UPI: neemgali@example',
  'NEFT or IMPS: Neem Gali Studio, account 000000000000, IFSC XXXX0000000',
  'GSTIN: 00XXXXX0000X0Z0',
  'Please quote the invoice number with your payment.',
].join('\n');

/** Impossible for the same reason. */
const SAMPLE_PHONE = '+91 00000 00000';

/** Invented businesses, with email addresses on domains reserved for examples. Days count from today. */
const SAMPLES: Sample[] = [
  {
    customerName: 'Sandalwood & Teak Interiors', email: 'accounts@sandalwoodteak.example.com', phone: SAMPLE_PHONE, number: 'NGS-1042',
    amountMinor: 14_750_000, currency: 'INR', issued: -58, due: -28,
    notes: 'Showroom signage in Kannada and English, second half of the fee. Includes 18% GST.',
    log: [
      [-26, 'contact-recorded', 'Sent Kavitha a copy of the invoice on WhatsApp.'],
      [-15, 'call', 'Spoke to Kavitha in accounts. The invoice is waiting for approval from their director.'],
    ],
    payments: [[-12, 5_000_000, 1_250_000, 'NEFT, first instalment.']],
  },
  {
    customerName: 'Gulmohar Lane Pet Clinic', email: 'office@gulmoharpets.example.org', phone: SAMPLE_PHONE, number: 'NGS-1047',
    amountMinor: 4_248_000, currency: 'INR', issued: -36, due: -6,
    notes: 'Appointment cards and reception posters. Includes 18% GST.',
  },
  {
    customerName: 'Jamun Grove Cricket Club', email: 'treasurer@jamungrove.example.org', number: 'NGS-1045',
    amountMinor: 6_490_000, currency: 'INR', issued: -44, due: -14,
    notes: 'Tournament programme and banners. The treasurer is easiest to reach after 6 pm.',
    followUp: 2, log: [[-4, 'promise', 'Imran says the club will pay by NEFT after Thursday’s committee meeting.']],
  },
  {
    customerName: 'Elaichi Corner Bakery', email: 'hello@elaichicorner.example.com', number: 'NGS-1051',
    amountMinor: 1_770_000, currency: 'INR', issued: -30, due: 0, notes: 'Festive menu boards. Usually pays by UPI.',
  },
  {
    customerName: 'Lotus Pedal Cycles', email: 'pay@lotuspedal.example.net', number: 'NGS-1053',
    amountMinor: 8_850_000, currency: 'INR', issued: -26, due: 4,
    notes: 'Workshop manual layout, 48 pages, in Hindi and English. Includes 18% GST.',
  },
  {
    customerName: 'Banyan Court Legal Associates', number: 'NGS-1055', amountMinor: 23_600_000, currency: 'INR',
    issued: -8, due: 22, notes: 'Stationery refresh. Send a printed invoice by courier, addressed to the office manager. They deduct TDS.',
  },
  {
    customerName: 'Elaichi Corner Bakery', email: 'hello@elaichicorner.example.com', number: 'NGS-1039',
    amountMinor: 944_000, currency: 'INR', issued: -40, due: -10, status: 'paid', paid: -9, notes: 'Loyalty cards. Paid by UPI.',
    log: [[-11, 'contact-recorded', 'Sent a short WhatsApp reminder the day before it was due.']],
  },
  {
    customerName: 'Moonlit Jharokha Theatre', email: 'production@moonlitjharokha.example.com', number: 'NGS-1056',
    amountMinor: 5_310_000, currency: 'INR', issued: 0, due: 30, status: 'draft',
    notes: 'Poster series. Confirm the print quantity and their GSTIN before issuing.',
  },
];

export function sampleRecords(today = todayLocal()): { invoices: Invoice[]; activity: Activity[] } {
  const invoices: Invoice[] = [];
  const activity: Activity[] = [];
  const at = (days: number, hour: number) => new Date(`${addDays(today, days)}T${hour}:00:00`).toISOString();

  SAMPLES.forEach(({ email, phone, payments = [], issued, due, status, paid, followUp, log = [], ...details }, index) => {
    const id = crypto.randomUUID();
    const createdAt = new Date(Date.parse(at(issued - 1, 10)) + index).toISOString();
    invoices.push({
      id,
      ...details,
      ...(email && { customerEmail: email }),
      ...(phone && { customerPhone: phone }),
      ...(payments.length > 0 && {
        payments: payments.map(([days, receivedMinor, tdsMinor, note]) => ({
          id: crypto.randomUUID(), on: addDays(today, days), receivedMinor, tdsMinor, note,
        })),
      }),
      issueDate: addDays(today, issued),
      dueDate: addDays(today, due),
      paymentInstructions: PAYMENT,
      ...(status && { statusOverride: status, statusSetOn: addDays(today, paid ?? issued) }),
      ...(paid !== undefined && { paidOn: addDays(today, paid) }),
      ...(followUp !== undefined && { nextFollowUp: addDays(today, followUp) }),
      archived: false,
      isSample: true,
      createdAt,
      updatedAt: createdAt,
    });
    const add = (when: string, kind: ActivityKind, text: string) => (
      activity.push({ id: crypto.randomUUID(), invoiceId: id, at: when, kind, text })
    );
    add(createdAt, 'created', 'Invoice added');
    for (const [days, kind, text] of log) add(at(days, 11), kind, text);
    for (const [days, receivedMinor, tdsMinor, note] of payments) {
      const money = (minor: number) => formatMoney(minor, details.currency);
      add(at(days, 12), 'payment', `${money(receivedMinor)} received, ${money(tdsMinor)} TDS deducted. ${note}`);
    }
    if (paid !== undefined) add(at(paid, 15), 'status', 'Overdue to Paid');
  });
  return { invoices, activity };
}
