import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addInvoice, createWorkspace, heading, openSection, PASSPHRASE, unlockWith } from './helpers';

/** Hindi reminders, recovery codes and automatic backups. */
const NEXT = 'marigold tram kettle nine';

async function makeCode(page: Page): Promise<string> {
  await openSection(page, 'Settings');
  await page.getByRole('button', { name: 'Make a recovery code' }).click();
  await page.getByLabel('Current passphrase', { exact: true }).fill('not the passphrase');
  await page.getByRole('button', { name: 'Show the code' }).click();
  await expect(page.getByText('This is not your current passphrase.')).toBeVisible();
  await page.getByLabel('Current passphrase', { exact: true }).fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Show the code' }).click();
  const code = await page.getByLabel('Recovery code', { exact: true }).innerText();
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText('Tick the box once you have kept the code.')).toBeVisible();
  await page.getByLabel('I have kept the code somewhere safe.').check();
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText(/^On\. Your code opens/)).toBeVisible();
  return code;
}

/** A real folder handle, from the browser's private storage, in place of the system's folder picker. */
async function fakeFolder(page: Page) {
  await page.addInitScript(() => {
    Object.assign(window, { showDirectoryPicker: async () => (
      (await navigator.storage.getDirectory()).getDirectoryHandle('My backups', { create: true })
    ) });
    const state = () => localStorage.getItem('test-permission') as PermissionState | null ?? 'granted';
    Object.assign(FileSystemHandle.prototype, {
      queryPermission: async () => state(),
      requestPermission: async () => { localStorage.removeItem('test-permission'); return 'granted'; },
    });
  });
}
const filesIn = (page: Page) => page.evaluate(async () => {
  const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('My backups');
  const files: { name: string; text: string }[] = [];
  for await (const handle of (folder as unknown as { values(): AsyncIterable<FileSystemFileHandle> }).values()) {
    files.push({ name: handle.name, text: await (await handle.getFile()).text() });
  }
  return files;
});

test('a long Hindi reminder is copied and each app opens for pasting', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const links: string[] = [];
    Object.assign(window, { links });
    HTMLAnchorElement.prototype.click = function click() { links.push(this.href); };
  });
  await createWorkspace(page);
  await openSection(page, 'Invoices');
  await page.getByRole('button', { name: /Prepare a follow-up, invoice/ }).first().click();
  await page.getByLabel('Wording').selectOption('hi');
  const message = await page.getByLabel('Message text').inputValue();
  expect(message).toContain('नमस्ते');
  for (const name of ['Open in WhatsApp', 'Open in messages', 'Open in email app']) {
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.getByRole('button', { name }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(message);
  }
  await expect(page.getByText(/^Message copied\. Paste it in WhatsApp/)).toBeVisible();
  const links = await page.evaluate(() => (window as unknown as { links: string[] }).links);
  expect(links).toHaveLength(3);
  expect(links[0]).toMatch(/^whatsapp:\/\/send\?(phone=\d+&)?text=$/);
  expect(links[1]).toMatch(/^sms:(\+\d+)?\?&body=$/);
  expect(links[2]).toMatch(/^mailto:.*\?subject=.+&body=$/);
  await expect(page.getByText('Prepared, not marked as sent')).toBeVisible();
});

test('a recovery code opens an account and a backup without the passphrase', async ({ page }) => {
  await createWorkspace(page, { samples: false, name: 'Asha' });
  await addInvoice(page, { customer: 'Juniper Test Co', number: 'JT-1', amount: '100' });
  await page.getByRole('button', { name: 'Log out' }).first().click();
  await page.getByRole('button', { name: 'Forgot your passphrase?' }).click();
  await expect(page.getByText(/this account has no recovery code/)).toBeVisible();
  await unlockWith(page, PASSPHRASE);
  const code = await makeCode(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save encrypted backup' }).click()]);
  const backup = await download.path();

  await page.getByRole('button', { name: 'Lock now' }).first().click();
  await page.getByRole('button', { name: 'Forgot your passphrase?' }).click();
  await page.getByRole('button', { name: 'Use your recovery code' }).click();
  await page.getByLabel('Recovery code', { exact: true }).fill('0000-0000-0000-0000-0000-0000');
  await page.getByLabel('New passphrase', { exact: true }).fill(NEXT);
  await page.getByLabel('Repeat new passphrase', { exact: true }).fill(NEXT);
  await page.getByRole('button', { name: 'Set passphrase and log in' }).click();
  await expect(page.getByText(/That code does not open this account/)).toBeVisible();
  await page.getByLabel('Recovery code', { exact: true }).fill(code.toLowerCase());
  await page.getByRole('button', { name: 'Set passphrase and log in' }).click();
  await openSection(page, 'Invoices');
  await expect(page.getByText('Juniper Test Co').first()).toBeVisible();
  await openSection(page, 'Settings');
  await expect(page.getByText(/^Off\. If you forget your passphrase/)).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).first().click();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Restore from an encrypted backup' }).click();
  await page.getByLabel('Backup file').setInputFiles(backup);
  await page.getByRole('button', { name: 'Use a recovery code instead' }).click();
  await page.getByLabel('Recovery code', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'Check backup' }).click();
  await page.getByLabel('Account name').fill('Restored');
  await page.getByRole('dialog').getByRole('button', { name: 'Restore backup' }).click();
  await expect(page.getByText(/characters for the new passphrase/)).toBeVisible();
  await page.getByLabel('New passphrase', { exact: true }).fill(NEXT);
  await page.getByLabel('Repeat new passphrase', { exact: true }).fill(NEXT);
  await page.getByRole('dialog').getByRole('button', { name: 'Restore backup' }).click();
  await openSection(page, 'Invoices');
  await expect(page.getByText('Juniper Test Co').first()).toBeVisible();
});

test('backs up to a chosen folder after changes, and asks when permission lapses', async ({ page }) => {
  await page.clock.install();
  await fakeFolder(page);
  await createWorkspace(page, { samples: false });
  await openSection(page, 'Settings');
  await page.getByRole('button', { name: 'Choose a folder' }).click();
  await expect(page.getByText(/^On\. Saving in “My backups”/)).toBeVisible();
  await expect(page.getByText('Backup saved to your folder')).toBeVisible();
  const [first] = await filesIn(page);
  expect(first?.name).toMatch(/^invoice-follow-up-auto-[0-9a-f]{6}-(sun|mon|tue|wed|thu|fri|sat)\.json$/);

  await addInvoice(page, { customer: 'Juniper Test Co', number: 'JT-1', amount: '100' });
  await page.clock.runFor(25_000);
  // Reading fails for a moment while the file is being replaced.
  await expect(async () => { expect((await filesIn(page))[0]?.text).not.toBe(first?.text); }).toPass({ timeout: 5000 });
  const files = await filesIn(page);
  expect(files).toHaveLength(1);
  expect(files[0]?.text).not.toContain('Juniper');

  // A backup from the folder is a normal one.
  await openSection(page, 'Settings');
  await page.getByRole('button', { name: 'Restore a backup' }).click();
  await page.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(files[0]!.text) });
  await page.getByLabel('Backup passphrase', { exact: true }).fill(PASSPHRASE);
  await page.getByRole('button', { name: 'Check backup' }).click();
  await expect(page.getByText(/with 1 invoice /)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  // The folder outlives the page. Without permission nothing is written, and the overview says so.
  await page.evaluate(() => localStorage.setItem('test-permission', 'prompt'));
  await page.reload();
  await unlockWith(page, PASSPHRASE);
  await openSection(page, 'Overview');
  await expect(page.getByText('Automatic backups are paused.')).toBeVisible();
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByText('Automatic backups are paused.')).toHaveCount(0);

  await openSection(page, 'Settings');
  await page.getByRole('main').getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByRole('button', { name: 'Choose a folder' })).toBeVisible();
  expect(await filesIn(page)).toHaveLength(1);
});

test('says so when a folder backup fails', async ({ page }) => {
  await fakeFolder(page);
  await createWorkspace(page);
  await openSection(page, 'Settings');
  await page.evaluate(() => { FileSystemFileHandle.prototype.createWritable = () => Promise.reject(new DOMException('gone', 'NotFoundError')); });
  await page.getByRole('button', { name: 'Choose a folder' }).click();
  await expect(page.getByText('The last backup could not be saved', { exact: false })).toBeVisible();
  await openSection(page, 'Overview');
  await expect(page.getByText('The last automatic backup could not be saved.')).toBeVisible();
});

for (const theme of ['Paper', 'Night Desk']) {
  test(`new safety screens meet WCAG AA in ${theme} @phone`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fakeFolder(page);
    const check = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect.soft(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(wide, `${where} scrolls sideways`).toBeLessThanOrEqual(0);
    };
    await page.goto('/');
    await page.getByRole('button', { name: theme }).click();
    await createWorkspace(page);
    await openSection(page, 'Settings');
    await page.getByRole('button', { name: 'Choose a folder' }).click();
    await page.getByRole('button', { name: 'Make a recovery code' }).click();
    await page.getByLabel('Current passphrase', { exact: true }).fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Show the code' }).click();
    await expect(page.getByRole('heading', { name: 'Keep this code safe' })).toBeVisible();
    await check('code');
    await page.getByLabel('I have kept the code somewhere safe.').check();
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByText(/^On\. Your code opens/)).toBeVisible();
    await check('settings');
    await page.getByRole('button', { name: 'Lock now' }).first().click();
    await expect(heading(page, 'Locked')).toBeVisible();
    await page.getByRole('button', { name: 'Forgot your passphrase?' }).click();
    await page.getByRole('button', { name: 'Use your recovery code' }).click();
    await check('recover');
  });
}
