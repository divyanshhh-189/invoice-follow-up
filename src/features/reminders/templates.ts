import {
  balanceOf, daysBetween, formatDate, formatMoney, lastContact, paidSoFar, statusOf, whatsappNumber,
  type Activity, type Invoice, type ReminderStage,
} from '../../data';

export interface ReminderDraft {
  subject: string;
  body: string;
}

export type Wording = 'en' | 'hi';
const SIGN_OFF: Record<Wording, string> = { en: 'Kind regards,', hi: 'सादर,' };

export const STAGES: { value: ReminderStage; label: string; hint: string }[] = [
  { value: 'before-due', label: 'Before the due date', hint: 'A courtesy note that payment is coming up.' },
  { value: 'after-due', label: 'Just after the due date', hint: 'A friendly nudge that assumes it slipped their mind.' },
  { value: 'later', label: 'Later follow-up', hint: 'Firmer, and asks for a payment date.' },
];

export interface TemplateInput {
  invoice: Invoice;
  activity: Activity[];
  today: string;
  /** Name for the sign-off. Left out when empty. */
  senderName?: string;
  /** Interest under the user's own terms. Mentioned only when given. */
  lateFeeMinor?: number;
}

/** Fills a template from the invoice alone. Nothing leaves the page. */
export function draftReminder(stage: ReminderStage, input: TemplateInput, wording: Wording = 'en'): ReminderDraft {
  return wording === 'hi' ? draftHindi(stage, input) : draftEnglish(stage, input);
}

const hindiDate = new Intl.DateTimeFormat('hi-IN-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Worded without the writer's gender, which Hindi verbs would otherwise show. */
function draftHindi(stage: ReminderStage, { invoice, activity, today, senderName, lateFeeMinor }: TemplateInput): ReminderDraft {
  const money = (minor: number) => formatMoney(minor, invoice.currency);
  const { receivedMinor, tdsMinor } = paidSoFar(invoice);
  const balance = balanceOf(invoice);
  const partly = balance > 0 && balance < invoice.amountMinor;
  const what = partly ? `इनवॉइस ${invoice.number} की बाकी राशि ${money(balance)}` : `इनवॉइस ${invoice.number} की राशि ${money(invoice.amountMinor)}`;
  const recorded = [receivedMinor > 0 && `${money(receivedMinor)} मिले हैं`, tdsMinor > 0 && `${money(tdsMinor)} TDS कटा है`].filter(Boolean).join(' और ');
  const sums = partly ? [`इनवॉइस कुल ${money(invoice.amountMinor)} का है। अब तक ${recorded}। धन्यवाद।`] : [];
  const due = hindiDate.format(new Date(`${invoice.dueDate}T00:00:00Z`));
  const daysLate = daysBetween(invoice.dueDate, today);
  const contacted = lastContact(invoice.id, activity) !== undefined;
  const paragraphs = [`नमस्ते ${invoice.customerName},`];
  let subject: string;
  if (stage === 'before-due') {
    subject = `इनवॉइस ${invoice.number}: भुगतान की तारीख ${due}`;
    const when = daysLate === 0 ? `आज (${due})` : daysLate === -1 ? `कल (${due})` : due;
    paragraphs.push(`${what} के भुगतान की तारीख ${when} है।`, ...sums, 'अगर भुगतान हो चुका है, तो धन्यवाद। आपको कुछ और करने की ज़रूरत नहीं है।');
  } else if (stage === 'after-due') {
    subject = `इनवॉइस ${invoice.number}: भुगतान की तारीख ${due} थी`;
    paragraphs.push(
      `आशा है आप ठीक होंगे। ${what} के भुगतान की तारीख ${due} थी, लेकिन हमें अभी तक भुगतान नहीं मिला है।`, ...sums,
      'कृपया बताएँ कि भुगतान कब तक हो पाएगा। अगर आप भुगतान कर चुके हैं, तो इस संदेश को अनदेखा करें।',
    );
  } else {
    subject = `इनवॉइस ${invoice.number}: भुगतान अब तक बाकी है`;
    const late = daysLate > 0 ? `, जिसे ${daysLate} दिन हो चुके हैं` : '';
    paragraphs.push(
      `यह संदेश ${what} के बारे में ${contacted ? 'दोबारा ' : ''}याद दिलाने के लिए है। भुगतान की तारीख ${due} थी${late}, और भुगतान अब तक बाकी है।`, ...sums,
      'कृपया जल्द भुगतान करें, या बताएँ कि किस तारीख तक भुगतान करेंगे। अगर इनवॉइस में कोई दिक्कत है, तो बताएँ। हम उसे सुलझाने में मदद करेंगे।',
    );
  }
  if (lateFeeMinor) paragraphs.push(`देर से भुगतान की हमारी शर्तों के अनुसार आज तक का ब्याज ${money(lateFeeMinor)} है।`);
  if (invoice.paymentInstructions.trim()) paragraphs.push(`भुगतान कैसे करें:\n${invoice.paymentInstructions.trim()}`);
  paragraphs.push(signed('hi', senderName));
  return { subject, body: paragraphs.join('\n\n') };
}

function draftEnglish(stage: ReminderStage, { invoice, activity, today, senderName, lateFeeMinor }: TemplateInput): ReminderDraft {
  const money = (minor: number) => formatMoney(minor, invoice.currency);
  const amount = money(invoice.amountMinor);
  const { receivedMinor, tdsMinor } = paidSoFar(invoice);
  const balance = balanceOf(invoice);
  const partly = balance > 0 && balance < invoice.amountMinor;
  const what = partly ? `the balance of ${money(balance)} on invoice ${invoice.number}` : `invoice ${invoice.number} for ${amount}`;
  const recorded = [receivedMinor > 0 && `${money(receivedMinor)} received`, tdsMinor > 0 && `${money(tdsMinor)} TDS deducted`]
    .filter(Boolean).join(' and ');
  /** Shows how the balance was worked out, so the customer can check it. */
  const sums = partly ? [`The invoice is for ${amount}. So far we have recorded ${recorded}, thank you.`] : [];
  const due = formatDate(invoice.dueDate);
  const daysLate = daysBetween(invoice.dueDate, today);
  const daysLeft = -daysLate;
  // Only claim an earlier message if the user recorded one.
  const contacted = lastContact(invoice.id, activity) !== undefined;

  const paragraphs = [`Hello ${invoice.customerName},`];
  let subject: string;

  switch (stage) {
    case 'before-due': {
      subject = partly ? `Invoice ${invoice.number}: balance due on ${due}` : `Invoice ${invoice.number} is due on ${due}`;
      const when = daysLeft === 0 ? `today, ${due}` : daysLeft === 1 ? `tomorrow, ${due}` : `on ${due}`;
      paragraphs.push(
        `This is a quick reminder that ${what} is due ${when}.`,
        ...sums,
        'If payment is already on its way, thank you, and there is nothing more to do.',
      );
      break;
    }
    case 'after-due':
      subject = partly ? `Invoice ${invoice.number}: balance was due on ${due}` : `Invoice ${invoice.number} was due on ${due}`;
      paragraphs.push(
        `I hope you are well. ${what.charAt(0).toUpperCase()}${what.slice(1)} was due on ${due}, and I haven't seen the payment arrive yet.`,
        ...sums,
        'Could you let me know when I can expect it? If you have already paid, please ignore this message.',
      );
      break;
    case 'later': {
      subject = partly ? `Invoice ${invoice.number}: balance still to pay` : `Invoice ${invoice.number} is still unpaid`;
      const late = daysLate > 0 ? `, which is now ${daysLate} ${daysLate === 1 ? 'day' : 'days'} ago` : '';
      paragraphs.push(
        `${contacted ? 'I am following up again about' : 'I am writing about'} ${what}. It was due on ${due}${late}, and ${partly ? 'we have not received it yet' : 'it is still unpaid on our side'}.`,
        ...sums,
        'Please could you arrange payment, or reply with the date you expect to pay? If something about the invoice is holding this up, tell me and I will help sort it out.',
      );
      break;
    }
  }

  if (lateFeeMinor) paragraphs.push(`Under our late payment terms, interest up to today comes to ${money(lateFeeMinor)}.`);
  if (invoice.paymentInstructions.trim()) {
    paragraphs.push(`How to pay:\n${invoice.paymentInstructions.trim()}`);
  }
  paragraphs.push(signed('en', senderName));

  return { subject, body: paragraphs.join('\n\n') };
}

/** Says why a template doesn't fit the invoice as it stands, if it doesn't. */
export function stageWarning(stage: ReminderStage, invoice: Invoice, today: string): string | undefined {
  const status = statusOf(invoice, today);
  if (status === 'paid') return 'This invoice is marked paid. Check that a reminder is still needed.';
  if (status === 'draft') return 'This invoice is still a draft. Send the invoice itself before a reminder.';
  const daysLate = daysBetween(invoice.dueDate, today);
  if (stage === 'before-due' && daysLate > 0) return 'The due date has passed, so this wording is out of date.';
  if (stage !== 'before-due' && daysLate <= 0) return 'This invoice is not past its due date yet, but this wording says it is.';
  return undefined;
}

/** Long links are cut off or refused by some apps, notably on Windows. */
export const LINK_SAFE_LENGTH = 1900;

/** Build this only in answer to the user's click, and never store it. */
export function mailtoLink(email: string | undefined, draft: ReminderDraft): string {
  const body = draft.body.replace(/\r?\n/g, '\r\n');
  const to = encodeURIComponent(email ?? '').replace(/%40/g, '@');
  return `mailto:${to}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Opens the WhatsApp app on this device. A wa.me web link would work too, but it sends the number and the message
 * to a website inside an address, so it is never used. Build this only in answer to the user's click, and never store it.
 */
export function whatsappLink(phone: string | undefined, text: string): string {
  const number = phone && whatsappNumber(phone);
  return `whatsapp://send?${number ? `phone=${number}&` : ''}text=${encodeURIComponent(text)}`;
}

/**
 * Opens the messages app on this device. `?&body=` is read by both Android and iPhone.
 * Build this only in answer to the user's click, and never store it.
 */
export function smsLink(phone: string | undefined, text: string): string {
  const number = phone && whatsappNumber(phone);
  return `sms:${number ? `+${number}` : ''}?&body=${encodeURIComponent(text)}`;
}

/** Changes the name under an edited message without touching the rest of it. */
export function replaceSignOff(body: string, from: string, to: string): string {
  for (const wording of ['en', 'hi'] as const) {
    const old = signed(wording, from);
    if (body.endsWith(old)) return body.slice(0, body.length - old.length) + signed(wording, to);
  }
  return body;
}

function signed(wording: Wording, name = ''): string {
  return name.trim() ? `${SIGN_OFF[wording]}\n${name.trim()}` : SIGN_OFF[wording];
}

// --- The user's own templates ---

export const PLACEHOLDERS = {
  customer: 'Customer name',
  invoice: 'Invoice number',
  amount: 'Invoice amount',
  balance: 'Amount still to pay',
  due_date: 'Due date',
  days_late: 'Days past the due date',
  late_fee: 'Interest under your late fee terms',
  how_to_pay: 'Payment instructions',
  my_name: 'Your name for the sign-off',
} as const;
type Placeholder = keyof typeof PLACEHOLDERS;
export type TemplateValues = Record<Placeholder, string>;

export function valuesFor({ invoice, today, senderName, lateFeeMinor }: TemplateInput): TemplateValues {
  const money = (minor: number) => formatMoney(minor, invoice.currency);
  return {
    customer: invoice.customerName,
    invoice: invoice.number,
    amount: money(invoice.amountMinor),
    balance: money(balanceOf(invoice)),
    due_date: formatDate(invoice.dueDate),
    days_late: String(Math.max(0, daysBetween(invoice.dueDate, today))),
    late_fee: lateFeeMinor ? money(lateFeeMinor) : '',
    how_to_pay: invoice.paymentInstructions.trim(),
    my_name: senderName?.trim() ?? '',
  };
}

const isPlaceholder = (name: string): name is Placeholder => Object.hasOwn(PLACEHOLDERS, name);

/** Fills everything in one pass, so text that came from an invoice is never read as a placeholder. */
export function fillTemplate({ subject, body }: ReminderDraft, values: TemplateValues): ReminderDraft {
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (whole, name: string) => (isPlaceholder(name) ? values[name] : whole));
  // A paragraph that is only a placeholder goes when there is nothing to put in it.
  const kept = body.split(/\n{2,}/).filter((part) => {
    const only = part.trim().match(/^\{(\w+)\}$/)?.[1];
    return !only || !isPlaceholder(only) || values[only] !== '';
  });
  return { subject: fill(subject), body: fill(kept.join('\n\n')) };
}

/** Puts placeholders where this invoice's details are, longest first so that none is cut up by a shorter one. */
export function toTemplate({ subject, body }: ReminderDraft, values: TemplateValues): ReminderDraft {
  const names = (['how_to_pay', 'customer', 'invoice', 'due_date', 'late_fee', 'balance', 'amount', 'my_name'] as const)
    .filter((name) => values[name].length > 2)
    .sort((a, b) => values[b].length - values[a].length);
  const pattern = new RegExp(names.map((name) => values[name].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const swap = (text: string) => (names.length ? text.replace(pattern, (found) => `{${names.find((name) => values[name] === found)}}`) : text);
  const days = Number(values.days_late) > 0 ? new RegExp(`\\b${values.days_late}(?= (?:days?|दिन))`, 'g') : undefined;
  const mark = (text: string) => (days ? swap(text).replace(days, '{days_late}') : swap(text));
  return { subject: mark(subject), body: mark(body) };
}

export const unknownPlaceholders = (text: string): string[] => (
  [...new Set([...text.matchAll(/\{(\w+)\}/g)].filter(([, name = '']) => !isPlaceholder(name)).map(([whole]) => whole))]
);
