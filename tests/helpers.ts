import { expect, type Page } from '@playwright/test';

export const PASSPHRASE = 'quiet ledger window seven';

/** Everything the form requires. The caller submits it. */
export async function fillNewAccount(page: Page, name: string, passphrase: string) {
  await page.getByLabel('Account name', { exact: true }).fill(name);
  await page.getByLabel('Passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel('Repeat passphrase', { exact: true }).fill(passphrase);
  await page.getByLabel(/I understand/).check();
}

export async function createWorkspace(page: Page, { samples = true, name = 'Test account' } = {}) {
  await page.goto('/');
  await fillNewAccount(page, name, PASSPHRASE);
  await page.getByLabel(/Start with sample invoices/).setChecked(samples);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

export const openSection = (page: Page, name: 'Overview' | 'Invoices' | 'Customers' | 'Reports' | 'Settings') =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: new RegExp(name) }).click();

export const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });

export async function unlockWith(page: Page, passphrase: string) {
  await page.getByLabel('Passphrase', { exact: true }).fill(passphrase);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}

export async function fillInvoice(page: Page, v: { customer: string; number: string; amount: string }) {
  await page.getByLabel('Customer name').fill(v.customer);
  await page.getByLabel('Invoice number').fill(v.number);
  await page.getByLabel('Amount').fill(v.amount);
}
export async function addInvoice(page: Page, v: { customer: string; number: string; amount: string }) {
  await page.getByRole('button', { name: 'Add invoice' }).first().click();
  await fillInvoice(page, v);
  await page.getByRole('button', { name: 'Review invoice' }).click();
  await page.getByRole('button', { name: 'Save invoice' }).click();
  await expect(heading(page, v.customer)).toBeVisible();
}
