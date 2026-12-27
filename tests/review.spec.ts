import { expect, test, type Page } from '@playwright/test';
import { PASSPHRASE, addInvoice, createWorkspace, heading, openSection, unlockWith } from './helpers';

/** Defects found in the independent check of the finished app. */

async function openFirst(page: Page, filter: string) {
  await openSection(page, 'Invoices');
  await page.locator('.tab', { hasText: filter }).click();
  await page.locator('.inv-open').first().click();
  await expect(page.locator('.inv-detail')).toBeVisible();
}

test('menus stay on screen on narrow phones', async ({ page }) => {
  await createWorkspace(page);
  await openFirst(page, 'Overdue');
  for (const width of [320, 375, 412]) {
    await page.setViewportSize({ width, height: 740 });
    for (const name of ['More actions', 'Change status']) {
      await page.getByRole('button', { name, exact: true }).click();
      const box = await page.getByRole('menu').boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await page.keyboard.press('Escape');
    }
  }
});

test('focus is never dropped when a control disappears', async ({ page }) => {
  await createWorkspace(page);
  await openFirst(page, 'Overdue');
  const record = page.getByRole('button', { name: 'Record a call, reply or note' });
  await record.click();
  await page.getByRole('button', { name: 'Add to log' }).click();
  await expect(record).toBeFocused();
  await page.getByRole('button', { name: 'Change date' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Change date' })).toBeFocused();
  await page.getByRole('button', { name: 'Mark paid' }).click();
  await expect(page.locator('#main h1')).toBeFocused();

  await openSection(page, 'Invoices');
  await page.locator('.inv-row input').first().check();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(heading(page, 'Invoices')).toBeFocused();

  await openSection(page, 'Settings');
  const check = page.getByRole('button', { name: 'Run privacy check' });
  await check.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Run the check again' })).toBeFocused();

  await page.getByRole('button', { name: 'Change passphrase' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Change passphrase' }).click();
  await expect(page.getByLabel('Current passphrase', { exact: true })).toBeFocused();
});

test('restoring a backup does not leave the focus on the replace button', async ({ page }) => {
  await createWorkspace(page);
  await openSection(page, 'Settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save encrypted backup' }).click();
  const file = await (await download).path();
  await page.getByRole('button', { name: 'Restore a backup' }).click();
  await page.getByLabel('Backup file').setInputFiles(file);
  await page.getByLabel('Backup passphrase', { exact: true }).fill(PASSPHRASE);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Restore this backup?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
});

test('the lock warning is readable while a dialog is open', async ({ page }) => {
  await page.clock.install();
  await createWorkspace(page);
  await openSection(page, 'Settings');
  await page.getByRole('button', { name: 'Restore a backup' }).click();
  await page.clock.runFor(4 * 60_000 + 40_000);
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Locking soon');
  await page.clock.runFor(60_000);
  await expect(heading(page, 'Locked')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a half-written note is not dropped without asking', async ({ page }) => {
  await createWorkspace(page);
  await openFirst(page, 'Overdue');
  await page.getByRole('button', { name: 'Record a call, reply or note' }).click();
  const details = page.getByRole('textbox', { name: /Details/ });
  await details.fill('They asked for a copy of the invoice.');
  for (const leave of [
    () => page.getByRole('button', { name: 'Edit', exact: true }).click(),
    () => page.getByRole('button', { name: 'Prepare reminder' }).click(),
    () => openSection(page, 'Overview'),
    () => page.goBack(),
  ]) {
    await leave();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(details).toHaveValue('They asked for a copy of the invoice.');
  }
  await page.getByRole('button', { name: 'Add to log' }).click();
  await expect(page.getByText('They asked for a copy of the invoice.')).toBeVisible();
  await openSection(page, 'Overview');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await openFirst(page, 'Overdue');
  await page.getByRole('button', { name: 'Record a call, reply or note' }).click();
  await details.fill('Unsaved');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete invoice' }).click();
  await expect(heading(page, 'Invoices')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a second reminder is logged on its own', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await createWorkspace(page);
  await openFirst(page, 'Overdue');
  await page.getByRole('button', { name: 'Prepare reminder' }).click();
  for (const stage of [/Just after the due date/, /Later follow-up/]) {
    await page.getByRole('radio', { name: stage }).check();
    await expect(page.getByText('Recorded in the activity log.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Copy message' }).click();
    await page.getByRole('button', { name: 'I sent this reminder' }).click();
    await expect(page.getByText('Recorded in the activity log.')).toBeVisible();
  }
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Type: just after the due date. Copied to the clipboard.')).toHaveCount(1);
  await expect(page.getByText('Type: later follow-up. Copied to the clipboard.')).toHaveCount(1);
});

test('a hand-set status says when it gives way, and can be set again', async ({ page }) => {
  await page.clock.install({ time: new Date(2027, 0, 4, 10) });
  await createWorkspace(page, { samples: false });
  await addInvoice(page, { customer: 'Status Test Co', number: 'ST-1', amount: '10' });
  const choose = async (name: string) => {
    await page.getByRole('button', { name: 'Change status' }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  await choose('Due');
  await expect(page.getByText('It changes to overdue once the due date has passed.')).toBeVisible();

  await page.clock.setSystemTime(new Date(2027, 1, 20, 10));
  await page.reload();
  await unlockWith(page, PASSPHRASE);
  await openFirst(page, 'Overdue');
  await expect(page.getByText('You set this status by hand')).toHaveCount(0);
  await choose('Due');
  await expect(page.getByText('It will not change with the due date.')).toBeVisible();
});
