import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addInvoice, createWorkspace, fillNewAccount, heading, openSection, PASSPHRASE, unlockWith } from './helpers';

const SECOND = 'marigold tram kettle nine';
const rail = (page: Page) => page.getByRole('complementary').first();
const logOut = (page: Page) => page.getByRole('button', { name: 'Log out' }).first().click();

async function addSecondAccount(page: Page, name = 'Ravi') {
  await logOut(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await fillNewAccount(page, name, SECOND);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

test('two people keep separate accounts on one device', async ({ page }) => {
  await createWorkspace(page, { samples: false, name: 'Asha' });
  await expect(rail(page)).toContainText('Asha');
  await addInvoice(page, { customer: 'Asha Customer', number: 'A-1', amount: '10' });
  await addSecondAccount(page);
  await openSection(page, 'Invoices');
  await expect(page.getByText('No invoices yet')).toBeVisible();

  await logOut(page);
  await expect(heading(page, 'Log in')).toBeVisible();
  await expect(page.getByText('You are logged out.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Ravi/ })).toBeChecked();
  await page.getByRole('radio', { name: /Asha/ }).check();
  await unlockWith(page, SECOND);
  await expect(page.getByText(/does not open this account/)).toBeVisible();
  await unlockWith(page, PASSPHRASE);
  await openSection(page, 'Invoices');
  await expect(page.getByText('Asha Customer').first()).toBeVisible();
});

test('locking keeps the account in front, and another can be chosen', async ({ page }) => {
  await createWorkspace(page, { name: 'Asha' });
  await addSecondAccount(page);
  await page.getByRole('button', { name: 'Lock now' }).first().click();
  await expect(heading(page, 'Locked')).toBeVisible();
  await expect(page.getByText('Ravi')).toBeVisible();
  await expect(page.getByText('Asha')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use another account' }).click();
  await page.getByRole('radio', { name: /Asha/ }).check();
  await unlockWith(page, PASSPHRASE);
  await expect(rail(page)).toContainText('Asha');
});

test('refuses a name that is taken; renames; logs out of every tab at once', async ({ page, context }) => {
  await createWorkspace(page, { name: 'Asha' });
  await logOut(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await fillNewAccount(page, 'asha', SECOND);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/already on this device/)).toBeVisible();
  await expect(page.getByLabel('Account name')).toBeFocused();
  await page.getByRole('button', { name: 'Back to log in' }).click();
  await unlockWith(page, PASSPHRASE);

  const other = await context.newPage();
  await other.goto('/');
  await unlockWith(other, PASSPHRASE);
  await expect(rail(other)).toContainText('Asha');
  await openSection(page, 'Settings');
  await page.getByRole('button', { name: 'Rename account' }).click();
  await page.getByLabel('Account name').fill('Asha Traders');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Account renamed')).toBeVisible();
  await expect(rail(other)).toContainText('Asha Traders');
  await logOut(other);
  await expect(heading(page, 'Log in')).toBeVisible();
});

test('logging out asks about unsaved edits', async ({ page }) => {
  await createWorkspace(page);
  await page.getByRole('button', { name: 'Add invoice' }).first().click();
  await page.getByLabel('Customer name').fill('Half finished');
  await logOut(page);
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Customer name')).toHaveValue('Half finished');
  await logOut(page);
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(heading(page, 'Log in')).toBeVisible();
});

test('a forgotten account can be deleted without touching the other', async ({ page }) => {
  await createWorkspace(page, { name: 'Asha' });
  await addSecondAccount(page);
  await openSection(page, 'Settings');
  await page.getByRole('main').getByRole('button', { name: 'Delete all local data' }).click();
  await expect(page.getByText('This deletes all 2 accounts on this device')).toBeVisible();
  await page.keyboard.press('Escape');
  await logOut(page);
  await page.getByRole('radio', { name: /Ravi/ }).check();
  await page.getByRole('button', { name: 'Forgot your passphrase?' }).click();
  await page.getByRole('button', { name: 'Delete this account' }).click();
  await expect(page.getByRole('dialog')).toContainText('Ravi');
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Ravi')).toHaveCount(0);
  await unlockWith(page, PASSPHRASE);
  await expect(rail(page)).toContainText('Asha');
});

for (const theme of ['Paper', 'Night Desk']) {
  test(`account screens meet WCAG AA in ${theme} @phone`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const check = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect.soft(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(wide, `${where} scrolls sideways`).toBeLessThanOrEqual(0);
    };
    const leave = async () => { await openSection(page, 'Settings'); await page.getByRole('main').getByRole('button', { name: 'Log out' }).click(); };
    await page.goto('/');
    await page.getByRole('button', { name: theme }).click();
    await createWorkspace(page, { name: 'AnAccountNameWithNoSpacesThatIsAsLongAsTheFormAllowsItToBe12' });
    await check('open');
    await leave();
    await page.getByRole('button', { name: 'Create account' }).click();
    await check('create another');
    await fillNewAccount(page, 'Ravi', SECOND);
    await page.getByRole('button', { name: 'Create account' }).click();
    await leave();
    await page.getByRole('button', { name: 'Forgot your passphrase?' }).click();
    await check('log in');
  });
}
