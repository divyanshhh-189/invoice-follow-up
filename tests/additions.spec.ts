import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addInvoice, createWorkspace, heading, openSection, PASSPHRASE, unlockWith } from './helpers';

/** Payments, CSV import, WhatsApp and backup reminders. */

const problems = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const found: string[] = [];
  problems.set(page, found);
  page.on('request', (r) => { if (!/^(http:\/\/localhost:5280\/|data:|blob:)/.test(r.url())) found.push(`request ${r.url()}`); });
  page.on('console', (m) => { if (!m.text().startsWith('[DOM]')) found.push(`console ${m.text()}`); });
  page.on('pageerror', (e) => found.push(`error ${e.message}`));
});
test.afterEach(({ page }) => { expect(problems.get(page)).toEqual([]); });

const file = (text: string, name = 'invoices.csv') => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const amount = (page: Page) => page.locator('.inv-headline .inv-amount');

test('part payments and TDS bring the balance down, settle the invoice and can be undone', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await addInvoice(page, { customer: 'Payment Test Co', number: 'PT-1', amount: '1000' });
  await page.getByRole('button', { name: 'Record a payment' }).click();
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByLabel('Amount received')).toBeFocused();
  await page.getByLabel('Amount received').fill('1000.01');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText(/₹0.01 more than the balance/)).toBeVisible();
  await page.getByLabel('Amount received').fill('400');
  await page.getByLabel('TDS deducted').fill('100');
  await expect(page.getByText('Leaves ₹500.00 to pay.')).toBeVisible();

  await openSection(page, 'Overview');
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(amount(page)).toHaveText('₹500.00 left to pay');
  await expect(page.getByRole('button', { name: 'Record a payment' })).toBeFocused();
  await page.getByRole('button', { name: 'Prepare reminder' }).click();
  await expect(page.getByLabel('Message text')).toHaveValue(/balance of ₹500\.00 on invoice PT-1/);
  await page.goBack();

  await page.getByRole('button', { name: 'Record a payment' }).click();
  await page.getByRole('button', { name: 'Fill in the full balance' }).click();
  await expect(page.getByLabel('Amount received')).toHaveValue('500.00');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.locator('.inv-headline .status')).toHaveText('Paid');
  await expect(page.getByRole('button', { name: 'Reopen' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Remove the payment/ }).last().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove payment' }).click();
  await expect(page.locator('.inv-headline .status')).toHaveText('Upcoming');
  await openSection(page, 'Invoices');
  await expect(page.locator('.inv-row')).toContainText('left of ₹1,000.00');
});

test('imports a CSV after a check, and skips what is already there', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await openSection(page, 'Invoices');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByLabel('Excel or CSV file').setInputFiles(file('PK', 'book.xls'));
  await expect(page.getByText(/“CSV UTF-8”/)).toBeVisible();

  const csv = 'My Firm\nBills\nBill Date,Bill No,Party Name,Amount,Due on,Mobile,Received,Region\n'
    + '25/11/2026,B-1,Asha Traders,"1,25,000.00",25/12/2026,98765 00000,25000,West\n'
    + '26/11/2026,B-2,Kiran Stores,500,,,,West\n26/11/2026,B-3,,500,,,,West\n';
  await page.getByLabel('Excel or CSV file').setInputFiles(file(csv));
  await expect(page.getByText('2 invoices ready, 1 row with a problem.')).toBeVisible();
  await expect(page.getByText('Row 6 B-3: No customer name.')).toBeVisible();
  await expect(page.getByText('Not imported: Region.')).toBeVisible();
  await expect(page.getByText('Payments without a date are recorded on the issue date.')).toBeVisible();
  await page.getByLabel('Amount', { exact: true }).selectOption('');
  await expect(page.getByText(/Pick a column for amount/)).toBeVisible();
  await page.getByLabel('Amount', { exact: true }).selectOption('Amount');
  await openSection(page, 'Overview');
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await page.getByRole('button', { name: 'Import 2 invoices' }).click();
  await expect(heading(page, 'Invoices')).toBeVisible();
  await expect(page.locator('.inv-open')).toHaveText(['Asha Traders', 'Kiran Stores']);
  await expect(page.locator('.inv-row').first()).toContainText('₹1,00,000.00');

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByLabel('Excel or CSV file').setInputFiles(file(csv));
  await expect(page.getByText(/^0 invoices ready, 2 already in the app/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import 0 invoices' })).toBeDisabled();
});

test('WhatsApp opens only on the click, through the app and never a website', async ({ page }) => {
  await page.addInitScript(() => {
    const links: string[] = [];
    Object.assign(window, { appLinks: links });
    HTMLAnchorElement.prototype.click = function click() { links.push(this.href); };
  });
  const links = () => page.evaluate(() => (window as unknown as { appLinks: string[] }).appLinks);
  await createWorkspace(page);
  await openSection(page, 'Invoices');
  await page.getByRole('button', { name: /Prepare a follow-up, invoice/ }).click();
  expect(await links()).toEqual([]);
  await page.getByRole('button', { name: 'Open in WhatsApp' }).click();
  const [link = ''] = await links();
  expect(link).toMatch(/^whatsapp:\/\/send\?phone=910000000000&text=Hello%20Gulmohar/);
  await expect(page.getByText('Prepared, not marked as sent')).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: 'Gulmohar Lane Pet Clinic' }).click();
  await expect(page.getByText(/Handed to WhatsApp/)).toBeVisible();
  await expect(page.getByText('Message sent, recorded by you')).toHaveCount(0);
});

test('suggests a backup when one is due, and stops once it is made', async ({ page }) => {
  await page.clock.install({ time: new Date(2027, 0, 4, 10) });
  const nudge = page.getByRole('complementary', { name: 'Backup reminder' });
  const nextDay = async (day: number) => {
    await page.clock.setSystemTime(new Date(2027, 0, day, 10));
    await page.reload();
    await unlockWith(page, PASSPHRASE);
    await openSection(page, 'Overview');
    await expect(page.locator('.tally')).toBeVisible();
  };
  await createWorkspace(page);
  await nextDay(6);
  await expect(nudge).toHaveCount(0); // Samples alone need no backup.
  await addInvoice(page, { customer: 'Backup Test Co', number: 'BT-1', amount: '10' });
  await nextDay(7);
  await expect(nudge).toContainText('No backup is recorded');
  await nudge.getByRole('button', { name: 'Remind me tomorrow' }).click();
  await expect(nudge).toHaveCount(0);
  await nextDay(8);
  const download = page.waitForEvent('download');
  await nudge.getByRole('button', { name: 'Save encrypted backup' }).click();
  await download;
  await expect(nudge).toHaveCount(0);
  await nextDay(20);
  await expect(nudge).toHaveCount(0); // Nothing changed.
  await addInvoice(page, { customer: 'Backup Test Co', number: 'BT-2', amount: '10' });
  await openSection(page, 'Overview');
  await expect(nudge).toContainText('12 days ago');
  await openSection(page, 'Settings');
  await expect(page.getByText(/Records have changed since/)).toBeVisible();
  await page.getByLabel('Remind me to back up').selectOption('Never');
  await openSection(page, 'Overview');
  await expect(nudge).toHaveCount(0);
});

for (const theme of ['Paper', 'Night Desk']) {
  test(`new screens meet WCAG AA in ${theme} @phone`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.clock.install({ time: new Date(2027, 0, 4, 10) });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const check = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect.soft(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(wide, `${where} scrolls sideways`).toBeLessThanOrEqual(0);
    };
    await page.goto('/');
    await page.getByRole('button', { name: theme }).click();
    await createWorkspace(page);
    await addInvoice(page, { customer: 'Screen Test Co', number: 'SC-1', amount: '10' });
    await page.clock.setSystemTime(new Date(2027, 0, 6, 10));
    await page.reload();
    await unlockWith(page, PASSPHRASE);
    await openSection(page, 'Overview');
    await expect(page.getByRole('complementary', { name: 'Backup reminder' })).toBeVisible();
    await check('backup reminder');
    await openSection(page, 'Invoices');
    await page.getByRole('button', { name: /Sandalwood/ }).first().click();
    await page.getByRole('button', { name: 'Record a payment' }).click();
    await check('payment form');
    await openSection(page, 'Invoices');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await check('import, empty');
    await page.getByLabel('Excel or CSV file').setInputFiles(file('Customer,Invoice No,Amount,Invoice date,Status,Email\nA very long customer name for a narrow screen,A-1,"12,50,000",01/12/2026,Paid,bad\nB,B-1,x,01/12/2026,,\nA very long customer name for a narrow screen,A-1,5,01/12/2026,,\n'));
    await expect(page.getByText(/1 invoice ready/)).toBeVisible();
    await check('import, checked');
  });
}
