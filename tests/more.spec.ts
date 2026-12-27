import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addInvoice, createWorkspace, heading, openSection, PASSPHRASE, unlockWith } from './helpers';

/** Customers, reports, GST invoices, UPI, templates, repeats, files, undo, shortcuts and recovered work. */

const GSTIN = '27AAPFU0939F1ZV';
const SHOTS = process.env.SHOTS;
const problems = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const found: string[] = [];
  problems.set(page, found);
  page.on('request', (r) => { if (!/^(http:\/\/localhost:5280\/|data:|blob:)/.test(r.url())) found.push(`request ${r.url()}`); });
  page.on('console', (m) => { if (!m.text().startsWith('[DOM]')) found.push(`console ${m.text()}`); });
  page.on('pageerror', (e) => found.push(`error ${e.message}`));
});
test.afterEach(({ page }) => { expect(problems.get(page)).toEqual([]); });

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

/** Accessible, and no wider than the window. Keeps a picture when SHOTS names a folder. */
async function check(page: Page, name: string) {
  await page.waitForTimeout(350);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize()!.width}.png`, fullPage: true });
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map(({ id, nodes }) => `${name} ${id}: ${nodes.map(({ target }) => target).join(' ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} is too wide`).toBeLessThanOrEqual(0);
}

async function saveBusiness(page: Page) {
  await openSection(page, 'Settings');
  await button(page, 'Add business details').click();
  await page.getByLabel('Business name').fill('Paper Lantern Studio');
  await page.getByLabel('Your GSTIN').fill('27AAPFU0939F1ZX');
  await page.getByLabel('UPI ID').fill('wrong');
  await button(page, 'Save details').click();
  await expect(page.getByText(/isn’t a valid GSTIN/)).toBeVisible();
  await expect(page.getByText(/Enter the whole UPI ID/)).toBeVisible();
  await page.getByLabel('Your GSTIN').fill(GSTIN);
  await page.getByLabel('UPI ID').fill('paper.lantern@examplebank');
  await page.getByLabel('Late interest, % a year').fill('18');
  await button(page, 'Save details').click();
  await expect(page.getByText(`GSTIN ${GSTIN}`)).toBeVisible();
}

async function gstInvoice(page: Page) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /Invoices/ }).click();
  await button(page, 'Add invoice').first().click();
  await page.getByLabel('Customer name').fill('Marigold Traders');
  await page.getByLabel('Invoice number').fill('PL/26-27/001');
  await page.getByLabel(/List the items/).check();
  await page.getByLabel('Place of supply').selectOption('27');
  await page.getByLabel('Description').fill('Brand design');
  await page.getByLabel('HSN or SAC').fill('998391');
  await page.getByLabel('Quantity').fill('2');
  await page.getByLabel('Rate (₹)').fill('5000');
  await page.getByLabel('GST %').fill('18');
}

test('a GST invoice adds up, prints, and carries a UPI code for the balance', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await saveBusiness(page);
  await gstInvoice(page);
  await expect(page.locator('.tax-lines__total')).toContainText('₹11,800.00');
  await check(page, 'gst-form');
  await button(page, 'Review invoice').click();
  await button(page, 'Save invoice').click();
  await expect(page.locator('.inv-headline .inv-amount')).toContainText('₹11,800.00');
  await expect(page.getByRole('img', { name: 'UPI QR code to pay ₹11,800.00' })).toBeVisible();
  const saved = page.waitForEvent('download');
  await button(page, 'Save as a picture').click();
  await (await saved).saveAs(`${SHOTS ?? test.info().outputDir}/upi-qr.png`);
  await check(page, 'gst-detail');
  await button(page, 'More actions').click();
  await page.getByRole('menuitem', { name: 'Print or save as PDF' }).click();
  const paper = page.getByRole('article', { name: 'Invoice preview' });
  for (const text of ['Tax invoice', GSTIN, '998391', 'CGST', 'SGST', '₹900.00', 'Original for recipient', 'Reverse charge: No']) await expect(paper).toContainText(new RegExp(text, 'i'));
  await check(page, 'print');
  if (SHOTS) await page.pdf({ path: `${SHOTS}/invoice.pdf`, format: 'A4' });
  await page.setViewportSize({ width: 360, height: 760 });
  await check(page, 'print');
  await button(page, 'Back').click();
  await check(page, 'gst-detail');
});

test('files are kept encrypted, open again unchanged, and go with the invoice', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await addInvoice(page, { customer: 'File Test Co', number: 'F-1', amount: '500' });
  const input = page.locator('[data-attach]');
  await input.setInputFiles({ name: 'run.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('x') });
  await expect(page.locator('.toast--error')).toContainText(/PDF/);
  await input.setInputFiles({ name: 'proof.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 proof text') });
  await expect(page.getByText('proof.pdf')).toBeVisible();
  await page.reload();
  await unlockWith(page, PASSPHRASE);
  await openSection(page, 'Invoices');
  await page.locator('.inv-row .inv-open').click();
  const saved = page.waitForEvent('download');
  await button(page, 'Save a copy of proof.pdf').click();
  const chunks: Buffer[] = [];
  for await (const chunk of await (await saved).createReadStream()) chunks.push(chunk as Buffer);
  expect(Buffer.concat(chunks).toString()).toBe('%PDF-1.4 proof text');
  await check(page, 'files');
  await button(page, 'More actions').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog')).toContainText('and its files');
});

test('customers, statements and reports show the samples', async ({ page }) => {
  await createWorkspace(page);
  await openSection(page, 'Customers');
  await check(page, 'customers');
  await page.locator('.cust-row').first().click();
  await check(page, 'customer');
  await button(page, 'Edit').click();
  await page.getByLabel(/terms|Days to pay/i).fill('15');
  await check(page, 'customer-form');
  await button(page, /^Save/).click();
  await button(page, 'Statement').click();
  await check(page, 'statement');
  await openSection(page, 'Reports');
  await expect(heading(page, 'Reports')).toBeVisible();
  await check(page, 'reports');
  await page.setViewportSize({ width: 360, height: 760 });
  await check(page, 'reports');
  await openSection(page, 'Customers');
  await check(page, 'customers');
});

test('reminders come in Hindi and in the user’s own wording', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await saveBusiness(page);
  await addInvoice(page, { customer: 'Words Test Co', number: 'W-1', amount: '700' });
  await button(page, 'Prepare reminder').click();
  const text = page.getByLabel('Message text');
  await expect(text).toHaveValue(/Paper Lantern Studio/);
  await page.getByLabel('Wording').selectOption('hi');
  await expect(text).toHaveValue(/[\u0900-\u097f]/);
  await expect(text).toHaveValue(/W-1/);
  await check(page, 'hindi');
  await page.getByLabel('Wording').selectOption('en');
  await text.fill('Dear Words Test Co, please pay ₹700.00 for W-1.');
  await button(page, 'Save as a new template').click();
  await page.getByLabel('Template name').fill('Short and plain');
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('Dear {customer}, please pay {balance} for {invoice}.');
  await check(page, 'template');
  await button(page, 'Save template').click();
  await expect(text).toHaveValue('Dear Words Test Co, please pay ₹700.00 for W-1.');
  await expect(page.getByLabel('Wording').locator('option:checked')).toHaveText('Short and plain');
  await openSection(page, 'Settings');
  await check(page, 'settings');
  await button(page, 'Delete Short and plain').click();
  await button(page, 'Delete template').click();
  await expect(page.getByText('Short and plain')).toBeHidden();
});

test('a repeating invoice makes drafts when its date comes', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await addInvoice(page, { customer: 'Repeat Test Co', number: 'R-7', amount: '900' });
  await button(page, 'More actions').click();
  await page.getByRole('menuitem', { name: 'Repeat this invoice' }).click();
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  await page.getByLabel('Next invoice on').fill(today);
  await check(page, 'repeat-dialog');
  await button(page, 'Start repeating').click();
  await openSection(page, 'Invoices');
  await button(page, 'Repeating').click();
  await check(page, 'repeats');
  await page.reload();
  await unlockWith(page, PASSPHRASE);
  await openSection(page, 'Invoices');
  await expect(page.locator('.inv-row')).toHaveCount(2);
  await expect(page.locator('.inv-row', { hasText: 'R-8' })).toContainText('Draft');
  await button(page, 'Repeating').click();
  await button(page, 'Pause the repeating invoice for Repeat Test Co').click();
  await expect(page.getByText('Paused', { exact: true }).first()).toBeVisible();
  await button(page, 'Stop the repeating invoice for Repeat Test Co').click();
  await button(page, 'Stop repeating').click();
  await expect(page.getByText('Nothing repeats yet')).toBeVisible();
});

test('changes can be undone, and shortcuts reach the main screens', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await addInvoice(page, { customer: 'Undo Test Co', number: 'U-1', amount: '100' });
  await button(page, 'More actions').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Delete/ }).click();
  await expect(page.getByText('Invoice deleted')).toBeVisible();
  await button(page, 'Undo').click();
  await expect(page.getByText('Undone')).toBeVisible();
  await openSection(page, 'Invoices');
  await expect(page.locator('.inv-row')).toContainText('Undo Test Co');
  await page.keyboard.press('4');
  await expect(heading(page, 'Reports')).toBeVisible();
  await page.keyboard.press('/');
  await expect(page.locator('#invoice-search')).toBeFocused();
  await page.keyboard.type('n1');
  await expect(page.locator('#invoice-search')).toHaveValue('n1');
  await page.keyboard.press('Tab');
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog')).toContainText('Add an invoice');
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await expect(heading(page, 'Add invoice')).toBeVisible();
});

test('unsaved work comes back after a lock', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await button(page, 'Add invoice').first().click();
  await page.getByLabel('Customer name').fill('Half Done Co');
  await page.getByLabel('Amount').fill('321');
  await page.waitForTimeout(2500);
  await page.reload();
  await unlockWith(page, PASSPHRASE);
  await expect(page.getByText(/an invoice for Half Done Co/)).toBeVisible();
  await check(page, 'leftover');
  await button(page, 'Continue').click();
  await expect(page.getByLabel('Amount')).toHaveValue('321');
});
