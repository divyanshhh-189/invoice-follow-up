import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addInvoice, createWorkspace, fillInvoice, heading, openSection, PASSPHRASE, unlockWith } from './helpers';

// Every test also proves the app makes no outside request, logs nothing and keeps records out of the address.
const seen = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const problems: string[] = [];
  seen.set(page, problems);
  page.on('request', (r) => { if (!/^(http:\/\/localhost:5280\/|data:|blob:)/.test(r.url())) problems.push(`request ${r.url()}`); });
  // Chrome's own hints about password forms are not app output.
  page.on('console', (m) => { if (!m.text().startsWith('[DOM]')) problems.push(`console ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`error ${e.message}`));
  page.on('framenavigated', (f) => { if (!/^http:\/\/localhost:5280\/(#\/(overview|invoices|settings))?$/.test(f.url())) problems.push(`address ${f.url()}`); });
});
test.afterEach(({ page }) => { expect(seen.get(page)).toEqual([]); });

test('first run checks the passphrase and explains the limits', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('No automatic sync')).toBeVisible();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Enter a name for the account.')).toBeVisible();
  await expect(page.getByLabel('Account name')).toBeFocused();
  await page.getByLabel('Account name').fill('Asha');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/^Use at least \d+ characters/)).toBeVisible();
  await expect(page.getByLabel('Passphrase', { exact: true })).toBeFocused();
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await page.getByLabel('Repeat passphrase', { exact: true }).fill('something else');
  await expect(page.getByText('The two passphrases are different.')).toBeVisible();
});

test('locks, rejects a wrong passphrase and opens with the right one', async ({ page }) => {
  await createWorkspace(page);
  await page.getByRole('button', { name: 'Lock now' }).click();
  await expect(heading(page, 'Locked')).toBeVisible();
  await expect(page.getByText('Sandalwood & Teak')).toHaveCount(0);
  await unlockWith(page, 'not the passphrase');
  await expect(page.getByText(/does not open this account/)).toBeVisible();
  await unlockWith(page, PASSPHRASE);
  await expect(page.getByText('To do today')).toBeVisible();
  await page.reload();
  await expect(heading(page, 'Log in')).toBeVisible();
});

test('locks after inactivity', async ({ page }) => {
  await page.clock.install();
  await createWorkspace(page);
  await openSection(page, 'Settings');
  await page.getByLabel('Lock after no activity for').selectOption('1');
  await page.clock.runFor(45_000);
  await expect(page.getByText(/Locking soon/)).toBeVisible();
  await page.keyboard.press('Shift');
  await expect(page.getByText(/Locking soon/)).toHaveCount(0);
  await page.clock.runFor(61_000);
  await expect(heading(page, 'Locked')).toBeVisible();
});

test('adds, reviews, warns about duplicates, edits, pays, archives and deletes', async ({ page }) => {
  await createWorkspace(page, { samples: false });
  await expect(page.getByText('Add your first invoice')).toBeVisible();
  await page.getByRole('button', { name: 'Add invoice' }).first().click();
  await page.getByRole('button', { name: 'Review invoice' }).click();
  await expect(page.locator('[aria-invalid=true]').first()).toBeFocused();
  await fillInvoice(page, { customer: 'Juniper Test Co', number: 'JT-1', amount: '1,250.50' });
  await page.getByRole('button', { name: 'Review invoice' }).click();
  await expect(heading(page, 'Check the details')).toBeVisible();
  await expect(page.getByText('1,250.50')).toBeVisible();
  await page.getByRole('button', { name: 'Save invoice' }).click();
  await expect(heading(page, 'Juniper Test Co')).toBeVisible();

  await page.getByRole('button', { name: 'Add invoice' }).first().click();
  await fillInvoice(page, { customer: 'juniper test co', number: 'jt-1', amount: '5' });
  await expect(page.getByText('This customer already has an invoice with this number')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(heading(page, 'Juniper Test Co')).toBeVisible();

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Amount').fill('99');
  await page.getByRole('button', { name: 'Review changes' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(/99\.00/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Mark paid' }).click();
  await expect(page.locator('.status--paid')).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.getByText(/left out of the overview/)).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete invoice' }).click();
  await expect(page.getByText('Invoice deleted')).toBeVisible();
  await openSection(page, 'Invoices');
  await expect(page.getByText('No invoices yet')).toBeVisible();
});

test('overview opens matching lists, and Back walks through the screens', async ({ page }) => {
  await createWorkspace(page);
  await page.getByRole('button', { name: /^Overdue/ }).click();
  await expect(heading(page, 'Invoices')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await page.getByRole('searchbox').or(page.locator('#invoice-search')).first().fill('jamun');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: /Jamun Grove/ }).first().click();
  await expect(heading(page, 'Jamun Grove Cricket Club')).toBeVisible();
  await page.goBack();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.goBack();
  await expect(page.getByText('To do today')).toBeVisible();
});

test('unsaved edits are kept until the user agrees to drop them', async ({ page }) => {
  await createWorkspace(page);
  await page.getByRole('button', { name: 'Add invoice' }).first().click();
  await page.getByLabel('Customer name').fill('Half finished');
  await openSection(page, 'Settings');
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Customer name')).toHaveValue('Half finished');
  await page.goBack();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Customer name')).toHaveValue('Half finished');
  await page.goBack();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByText('To do today')).toBeVisible();
});

test('a prepared reminder is copied but never counted as sent', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await createWorkspace(page);
  await openSection(page, 'Invoices');
  await page.getByRole('button', { name: /Gulmohar/ }).first().click();
  await page.getByRole('button', { name: 'Prepare reminder' }).click();
  await page.getByLabel('Message text').fill('Edited wording for Gulmohar');
  await page.getByRole('button', { name: 'Copy message' }).click();
  await expect(page.getByText('Message copied. It has not been sent')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Edited wording for Gulmohar');
  await page.goBack();
  await expect(page.getByText('Reminder prepared, not sent by this app')).toBeVisible();
  await expect(page.getByText('Message sent, recorded by you')).toHaveCount(0);

  await page.getByRole('button', { name: 'Record a call, reply or note' }).click();
  await page.getByLabel('What happened').selectOption('promise');
  await page.getByRole('textbox', { name: /^Details/ }).fill('Paying on Friday');
  await page.getByRole('button', { name: 'Add to log' }).click();
  await expect(page.getByText('Paying on Friday')).toBeVisible();
});

test('opening the email app does not leave or lose the message', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => { dialogs.push(d.type()); void d.dismiss(); });
  await createWorkspace(page);
  await openSection(page, 'Invoices');
  await page.getByRole('button', { name: /Gulmohar/ }).first().click();
  await page.getByRole('button', { name: 'Prepare reminder' }).click();
  await page.getByLabel('Message text').fill('My own wording');
  await page.getByRole('button', { name: 'Open in email app' }).click();
  await expect(page.getByText(/not marked as sent/)).toBeVisible();
  await expect(page.getByLabel('Message text')).toHaveValue('My own wording');
  expect(dialogs).toEqual([]);
  // The mail link the user just asked for is the one address that may leave the page.
  const problems = seen.get(page) ?? [];
  expect(problems.filter((p) => !/^(request mailto:|console Launched external handler)/.test(p))).toEqual([]);
  problems.length = 0;
});

test('bulk actions change only local records', async ({ page }) => {
  await createWorkspace(page);
  await openSection(page, 'Invoices');
  await page.getByLabel('Select all invoices shown').check();
  const bar = page.getByRole('region', { name: 'Actions for selected invoices' });
  // Reminders are reviewed one at a time. Nothing in this bar sends.
  await expect(bar.getByRole('button', { name: /send/i })).toHaveCount(0);
  await bar.getByRole('button', { name: 'Change status' }).click();
  await page.getByRole('menuitem', { name: 'Paid' }).click();
  await openSection(page, 'Overview');
  await expect(page.getByText('Nothing overdue')).toBeVisible();
});

test('changes the passphrase, backs up and restores in an empty browser', async ({ page, browser }) => {
  await createWorkspace(page, { samples: false });
  await addInvoice(page, { customer: 'Backup Customer', number: 'BK-1', amount: '10' });
  await openSection(page, 'Settings');
  await page.getByRole('button', { name: 'Change passphrase' }).click();
  await page.getByLabel('Current passphrase', { exact: true }).fill('wrong one entirely');
  await page.getByLabel('New passphrase', { exact: true }).fill('a brand new passphrase');
  await page.getByLabel('Repeat new passphrase', { exact: true }).fill('a brand new passphrase');
  await page.getByLabel(/somewhere safe/).check();
  const change = page.getByRole('dialog').getByRole('button', { name: 'Change passphrase' });
  await change.click();
  await expect(page.getByText('This is not the current passphrase.')).toBeVisible();
  await page.getByLabel('Current passphrase', { exact: true }).fill(PASSPHRASE);
  await change.click();
  await expect(page.getByText(/Passphrase changed/)).toBeVisible();

  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save encrypted backup' }).click();
  const path = await (await waiting).path();
  const { readFileSync } = await import('node:fs');
  expect(readFileSync(path, 'utf8')).not.toContain('Backup Customer');

  const other = await (await browser.newContext()).newPage();
  await other.goto('http://localhost:5280/');
  await other.getByRole('button', { name: 'Restore from an encrypted backup' }).click();
  await other.getByLabel('Backup file').setInputFiles(path);
  await other.getByLabel('Backup passphrase', { exact: true }).fill(PASSPHRASE);
  await other.getByRole('button', { name: 'Check backup' }).click();
  await expect(other.getByRole('alert')).toBeVisible();
  await other.getByLabel('Backup passphrase', { exact: true }).fill('a brand new passphrase');
  await other.getByRole('button', { name: 'Check backup' }).click();
  await expect(other.getByText(/1 invoice/)).toBeVisible();
  await other.getByRole('button', { name: 'Restore backup' }).click();
  await openSection(other, 'Invoices');
  await expect(other.getByText('Backup Customer')).toBeVisible();
  await other.context().close();

  await page.getByRole('button', { name: 'Lock now' }).first().click();
  await unlockWith(page, 'a brand new passphrase');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
});

test('CSV needs a confirmation; privacy check passes; samples and all data can be deleted', async ({ page }) => {
  await createWorkspace(page);
  await openSection(page, 'Settings');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  await expect(page.getByRole('dialog')).toContainText('plain text');
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export unencrypted CSV' }).click();
  expect((await waiting).suggestedFilename()).toContain('unencrypted');
  await page.getByRole('button', { name: 'Run privacy check' }).click();
  await expect(page.getByText('No remote data endpoints are configured.')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Delete samples' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete samples' }).click();
  await expect(page.getByText('Sample invoices deleted')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Delete all local data' }).click();
  const erase = page.getByRole('button', { name: 'Delete everything' });
  await expect(erase).toBeDisabled();
  await page.getByLabel('Type DELETE to confirm').fill('delete');
  await erase.click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
});

test('locking in one tab locks the others', async ({ page, context }) => {
  await createWorkspace(page);
  const second = await context.newPage();
  await second.goto('/');
  await unlockWith(second, PASSPHRASE);
  await expect(second.getByText('To do today')).toBeVisible();
  await second.getByRole('button', { name: 'Lock now' }).click();
  await expect(heading(page, 'Locked')).toBeVisible();
});

for (const theme of ['Paper', 'Night Desk']) {
  test(`screens meet WCAG AA in ${theme} @phone`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const check = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect.soft(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(wide, `${where} scrolls sideways`).toBeLessThanOrEqual(0);
    };
    await page.goto('/');
    await page.getByRole('button', { name: theme }).click();
    await check('first run');
    await createWorkspace(page);
    await check('overview');
    await openSection(page, 'Settings');
    await page.getByRole('button', { name: 'Run privacy check' }).click();
    await expect(page.getByText(/^Checked/)).toBeVisible();
    await check('settings');
    await page.getByRole('button', { name: 'Change passphrase' }).click();
    await check('dialog');
    await page.keyboard.press('Escape');
    await openSection(page, 'Invoices');
    await check('list');
    await page.getByRole('button', { name: /Gulmohar/ }).first().click();
    await check('detail');
    await page.getByRole('button', { name: 'Prepare reminder' }).click();
    await check('composer');
    await page.getByRole('button', { name: 'Add invoice' }).first().click();
    await check('form');
    await page.getByRole('button', { name: 'Lock now' }).first().click();
    await check('lock');
  });
}
