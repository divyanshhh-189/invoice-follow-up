import { expect, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { createWorkspace, heading, openSection } from './helpers';

test('reminds the selected invoices one after another', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await createWorkspace(page);
  await openSection(page, 'Invoices');
  await page.getByLabel('Select all invoices shown').check();
  await page.getByRole('button', { name: 'Remind selected' }).click();

  const progress = page.getByText(/^Reminder 1 of \d+$/);
  await expect(progress).toBeVisible();
  const total = Number((await progress.innerText()).split(' ').pop());
  expect(total).toBeGreaterThan(2);
  const who = page.locator('.page-head__sub');
  const first = await who.innerText();

  await page.getByRole('button', { name: 'Copy message' }).click();
  await page.getByRole('button', { name: 'I sent this reminder' }).click();
  await page.getByRole('button', { name: 'Next invoice' }).click();
  await expect(page.getByText(`Reminder 2 of ${total}`)).toBeVisible();
  expect(await who.innerText()).not.toBe(first);
  // The new invoice starts clean.
  await expect(page.getByText('Prepared, not marked as sent')).toHaveCount(0);

  // Changed wording is not thrown away without asking.
  await page.getByLabel('Message text').fill('My own words');
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Message text')).toHaveValue('My own words');
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();

  for (let at = 3; at <= total; at++) {
    await expect(page.getByText(`Reminder ${at} of ${total}`)).toBeVisible();
    await page.getByRole('button', { name: at === total ? 'Finish' : 'Skip' }).click();
  }
  await expect(heading(page, 'Invoices')).toBeVisible();
});

test('hands a text message to the messages app and logs it as prepared', async ({ page }) => {
  await page.addInitScript(() => {
    const links: string[] = [];
    Object.assign(window, { links });
    HTMLAnchorElement.prototype.click = function click() { links.push(this.href); };
  });
  await createWorkspace(page);
  await openSection(page, 'Invoices');
  await page.getByRole('button', { name: /Prepare a follow-up, invoice/ }).click();
  await page.getByRole('button', { name: 'Open in messages' }).click();
  const [link = ''] = await page.evaluate(() => (window as unknown as { links: string[] }).links);
  expect(link).toMatch(/^sms:(\+\d+)?\?&body=/);
  await expect(page.getByText('Prepared, not marked as sent')).toBeVisible();
});

test('the built app opens with the server gone, under the hosted headers', async ({ page }) => {
  test.skip(!existsSync('dist/sw.js'), 'run the build first');
  const rules: { source: string; headers: { key: string; value: string }[] }[] = JSON.parse(readFileSync('vercel.json', 'utf8')).headers;
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const server = createServer((request, response) => {
    const path = new URL(request.url!, 'http://localhost').pathname;
    const file = join('dist', path === '/' ? 'index.html' : path);
    if (!existsSync(file)) { response.writeHead(404).end(); return; }
    const headers: Record<string, string> = { 'content-type': types[extname(file)]!, connection: 'close' };
    for (const rule of rules) if (new RegExp(`^${rule.source}$`).test(path)) for (const h of rule.headers) headers[h.key] = h.value;
    response.writeHead(200, headers).end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, 'localhost', done));
  const { port } = server.address() as { port: number };
  await page.goto(`http://localhost:${port}/`);
  await page.getByLabel('Account name', { exact: true }).waitFor();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await page.reload();
  await expect(page.getByLabel('Account name', { exact: true })).toBeVisible();
});
