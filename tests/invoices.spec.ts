import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fillNewAccount } from './helpers';

const PASS = 'correct horse battery';

async function openInvoices(page: Page, samples = true) {
  await page.goto('/');
  await fillNewAccount(page, 'Test account', PASS);
  await page.getByLabel(/Start with sample/).setChecked(samples);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('navigation').getByRole('button', { name: /Invoices/ }).click();
  await expect(page.getByRole('heading', { name: 'Invoices', level: 1 })).toBeVisible();
}
const accessible = async (page: Page) => {
  await page.waitForTimeout(400); // let the entrance fades finish, or contrast is read mid-fade
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
};

test('add an invoice: validation, review, duplicate warning, leave guard', async ({ page }) => {
  await openInvoices(page, false);
  await expect(page.getByText('No invoices yet')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Add invoice' }).click();

  await page.getByRole('button', { name: 'Review invoice' }).click();
  await expect(page.getByLabel('Customer name')).toBeFocused();
  await expect(page.locator('[aria-invalid=true]')).toHaveCount(3);
  await accessible(page);

  await page.getByLabel('Customer name').fill('Harrow Glass');
  await page.getByLabel('Invoice number').fill('HG-1');
  await page.getByLabel('Amount').fill('1,250.5');
  await page.getByRole('button', { name: 'Review invoice' }).click();
  await expect(page.getByRole('heading', { name: 'Check the details' })).toBeFocused();
  await expect(page.getByText('₹1,250.50')).toBeVisible();
  await page.getByRole('button', { name: 'Save invoice' }).click();
  await expect(page.getByRole('heading', { name: 'Harrow Glass' })).toBeVisible();

  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Harrow Glass' })).toBeVisible();

  await page.getByRole('navigation').getByRole('button', { name: /Invoices/ }).click();
  await expect(page.locator('.inv-open')).toHaveText(['Harrow Glass']);
  await page.locator('.inv-open').click();
  await page.goBack();
  await expect(page.locator('.inv-open')).toHaveText(['Harrow Glass']);
  await expect(page.locator('.inv-open')).toBeFocused();

  await page.getByRole('button', { name: 'Add invoice' }).click();
  await page.getByLabel('Customer name').fill('harrow glass');
  await page.getByLabel('Invoice number').fill('hg-1');
  await expect(page.getByText('This customer already has an invoice with this number')).toBeVisible();

  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Invoice number')).toHaveValue('hg-1');
  await page.goBack();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByRole('heading', { name: 'Invoices', level: 1 })).toBeVisible();
  expect(page.url()).toMatch(/#\/invoices$/);
});

test('search, filter, sort and move by keyboard', async ({ page }) => {
  await openInvoices(page);
  await accessible(page);
  await page.getByLabel('Search customer, number or notes').fill('tournament');
  await expect(page.locator('.inv-open')).toHaveText(['Jamun Grove Cricket Club']);
  await page.getByLabel('Search customer, number or notes').fill('nothing like this');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('button', { name: /^Paid/ }).click();
  await expect(page.locator('.inv-open')).toHaveText(['Elaichi Corner Bakery']);
  await page.getByRole('button', { name: /^Overdue/ }).click();
  await expect(page.locator('.inv-open')).toHaveCount(3);
  await page.getByRole('button', { name: 'Customer', exact: true }).click();
  await expect(page.locator('.inv-open')).toHaveText(['Gulmohar Lane Pet Clinic', 'Jamun Grove Cricket Club', 'Sandalwood & Teak Interiors']);
  await page.locator('.inv-open').first().focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Jamun Grove Cricket Club' })).toBeFocused();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('.inv-open').nth(1)).toBeFocused();
});

test('bulk status, archive and confirmed CSV export', async ({ page }) => {
  await openInvoices(page);
  await page.locator('.inv-row input').nth(0).check();
  await page.locator('.inv-row input').nth(1).check();
  await accessible(page);
  await page.getByRole('button', { name: 'Export CSV' }).click();
  await expect(page.getByRole('dialog')).toContainText('unencrypted');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export unencrypted CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^invoices-[\d-]+\.csv$/);
  await page.getByRole('button', { name: 'Change status' }).click();
  await page.getByRole('menuitem', { name: 'Paid' }).click();
  await expect(page.locator('.inv-open')).toHaveCount(5);
  await page.locator('.inv-row input').first().check();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.getByRole('button', { name: /^Archived/ }).click();
  await expect(page.locator('.inv-open')).toHaveCount(1);
});

test('detail: record a promise, change dates and status, delete', async ({ page }) => {
  await openInvoices(page);
  await page.getByRole('button', { name: 'Gulmohar Lane Pet Clinic' }).click();
  await accessible(page);
  await page.getByRole('button', { name: 'Record a call, reply or note' }).click();
  await page.getByLabel('What happened').selectOption('promise');
  await page.getByRole('textbox', { name: 'Details' }).fill('Paying on Friday');
  await page.getByRole('button', { name: 'In 3 days' }).click();
  await accessible(page);
  await page.getByRole('button', { name: 'Add to log' }).click();
  await expect(page.locator('.inv-entry').filter({ hasText: 'Promise to pay' })).toContainText('Paying on Friday');
  await expect(page.getByText('in 3 days (your date)')).toBeVisible();
  await page.getByRole('button', { name: 'Use suggested date' }).click();
  await expect(page.getByText('(suggested)')).toBeVisible();
  await page.getByRole('button', { name: 'Mark paid' }).click();
  await expect(page.locator('.inv-headline .status')).toHaveText('Paid');
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(page.locator('.inv-headline .status')).toHaveText('Overdue');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete invoice' }).click();
  await expect(page.locator('.inv-open')).toHaveCount(6);
  await expect(page.locator('.inv-open').filter({ hasText: 'Gulmohar' })).toHaveCount(0);
});

test('reminder: edit, copy, and only the user records it as sent', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openInvoices(page);
  await page.getByRole('button', { name: /Prepare a follow-up, invoice/ }).click();
  await expect(page.getByLabel('Just after the due date')).toBeChecked();
  await accessible(page);
  await page.getByLabel('Message text').fill('My own words');
  await page.getByLabel('Later follow-up').click();
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await expect(page.getByLabel('Message text')).toHaveValue('My own words');
  await page.getByRole('button', { name: 'Copy message' }).click();
  await expect(page.getByText('Prepared, not marked as sent')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('My own words');

  await page.getByRole('button', { name: 'Back', exact: true }).click();
  const row = page.locator('.inv-row').filter({ hasText: 'Gulmohar' });
  await expect(row).toContainText('None yet');
  await row.getByRole('button', { name: /Prepare a follow-up/ }).click();
  await page.getByRole('button', { name: 'Copy message' }).click();
  await page.getByRole('button', { name: 'I sent this reminder' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(row).toContainText('today');
  await expect(row).toContainText('Follow up on');
});

for (const width of [390, 800, 1041, 1201, 1241, 1280]) {
  test(`no sideways overflow at ${width}px, night theme passes contrast`, async ({ page }) => {
    await openInvoices(page);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'night'; });
    await page.setViewportSize({ width, height: 800 });
    const fits = () => page.evaluate(() => {
      const edge = (el: Element) => Math.ceil((el.closest('table') ?? document.querySelector('main')!).getBoundingClientRect().right);
      return [...document.querySelectorAll('main .btn, main td, main .input')].every((el) => el.getBoundingClientRect().right <= edge(el))
        && document.documentElement.scrollWidth <= window.innerWidth;
    });
    expect(await fits()).toBe(true);
    await accessible(page);
    await page.locator('.inv-open').first().click();
    expect(await fits()).toBe(true);
    await accessible(page);
    await page.getByRole('button', { name: 'Prepare reminder' }).click();
    expect(await fits()).toBe(true);
    await accessible(page);
  });
}

test('email link is built only on the click and logs as prepared, not sent', async ({ page }) => {
  await page.addInitScript(() => {
    const links: string[] = [];
    Object.assign(window, { mailLinks: links });
    HTMLAnchorElement.prototype.click = function click() { links.push(this.href); };
  });
  const mailLinks = () => page.evaluate(() => (window as unknown as { mailLinks: string[] }).mailLinks);
  await openInvoices(page);
  await page.getByRole('button', { name: /Prepare a follow-up, invoice/ }).click();
  expect(await mailLinks()).toEqual([]);
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open in email app' }).click();
  const [link = ''] = await mailLinks();
  expect(link).toMatch(/^mailto:office@gulmoharpets\.example\.org\?subject=Invoice%20NGS-1047/);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Gulmohar Lane Pet Clinic' }).click();
  await expect(page.locator('.inv-entry').first()).toContainText('Reminder prepared, not sent by this app');
});
