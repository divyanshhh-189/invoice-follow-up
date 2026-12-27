#!/usr/bin/env node
/**
 * Network audit in a real browser, run against the built app (`npm run build` first).
 *
 * 1. Uses the app as a person would, with made-up marker text in every field, while recording all network traffic.
 *    Passes only if every request is a plain load of one of the app's own files and no marker shows up in a
 *    request, the address, the page title, the console, or the browser's stored data.
 * 2. Tries to send data out of the page in every way a script could, to a second local server that stands in for
 *    a remote one. Passes only if nothing arrives, and if the same attempts do arrive from a page without the
 *    app's policy, which shows that the test itself works.
 *
 * Set CHROME_PATH to use a browser other than Playwright's own.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const MARKER = 'ZQAUDIT';
const PASSPHRASE = 'zqaudit passphrase only for this test';

const problems = [];
const expect = (ok, problem) => { if (!ok) problems.push(problem); };

async function listen(handler) {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, 'localhost', done));
  return { server, port: server.address().port };
}

/** Serves the built app. "/no-policy" is an empty page without the app's policy, for comparison. */
function serveApp(request, response) {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (path === '/no-policy') {
    response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Comparison</title><body></body>');
    return;
  }
  const file = join(dist, path === '/' ? 'index.html' : path);
  if (!file.startsWith(dist + sep) || !existsSync(file)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
}

/** A tour of the app that puts marker text everywhere a user can type. */
async function useTheApp(page) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const menu = page.getByRole('navigation', { name: 'Main' });

  await page.getByLabel('Account name', { exact: true }).fill('Audit account');
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await page.getByLabel('Repeat passphrase', { exact: true }).fill(PASSPHRASE);
  await page.getByRole('checkbox', { name: /I understand/ }).check();
  await button('Create account').click();

  await button('Add invoice').first().click();
  await page.getByLabel('Customer name').fill(`${MARKER} customer`);
  await page.getByLabel('Customer email').fill(`${MARKER.toLowerCase()}@example.com`);
  await page.getByLabel('Customer phone').fill('+99 1112223334');
  await page.getByLabel('Invoice number').fill(`${MARKER}-1`);
  await page.getByLabel('Amount').fill('1234.50');
  await page.getByLabel('Payment instructions').fill(`${MARKER} account`);
  await page.getByLabel('Notes').fill(`${MARKER} note`);
  await button('Review invoice').click();
  await button('Save invoice').click();

  await button('Record a payment').click();
  await page.getByLabel('Amount received').fill('10');
  await page.getByLabel('Payment note').fill(`${MARKER} reference`);
  await button('Save payment').click();
  await page.getByText(`${MARKER} reference`).first().waitFor();

  await page.locator('[data-attach]').setInputFiles({ name: `${MARKER}-proof.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4 ${MARKER} file text`) });
  await page.getByText(`${MARKER}-proof.pdf`).first().waitFor();

  await menu.getByRole('button', { name: 'Settings', exact: true }).click();
  await button('Add business details').click();
  await page.getByLabel('Business name').fill(`${MARKER} business`);
  await page.getByLabel('Address').fill(`${MARKER} street`);
  await page.getByLabel('UPI ID').fill(`${MARKER.toLowerCase()}@examplebank`);
  await button('Save details').click();
  await button('New template').click();
  await page.getByLabel('Template name').fill(`${MARKER} template`);
  await button('Save template').click();
  await page.getByText(`${MARKER} template`).first().waitFor();

  // Unfinished work is saved by itself, so it must be encrypted too.
  await button('Add invoice').first().click();
  await page.getByLabel('Customer name').fill(`${MARKER} unfinished`);
  await page.waitForTimeout(2000);
  await page.reload();
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await page.keyboard.press('Enter');
  await page.getByText(`${MARKER} unfinished`).waitFor();

  await menu.getByRole('button', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`${MARKER} customer`) }).click();
  await button('Statement').click();
  await page.getByText(`${MARKER} business`).first().waitFor();
  await menu.getByRole('button', { name: 'Reports', exact: true }).click();
  await page.getByRole('button', { name: `${MARKER} customer` }).click();
  await page.getByRole('button', { name: new RegExp(`${MARKER}-1`) }).click();
  await page.getByRole('img', { name: /UPI QR code/ }).waitFor();

  await button('Prepare reminder').click();
  await page.getByLabel('Message text').fill(`${MARKER} message`);
  await button('Copy message').click();

  await menu.getByRole('button', { name: /^Invoices/ }).click();
  const leave = button('Discard changes');
  if (await leave.isVisible()) await leave.click();
  await button('Import').click();
  await page.getByLabel('Excel or CSV file').setInputFiles({
    name: `${MARKER}.csv`, mimeType: 'text/csv',
    buffer: Buffer.from(`Customer,Invoice No,Amount,Invoice date\n${MARKER} imported,${MARKER}-2,500,2026-12-01\n`),
  });
  await button('Import 1 invoice').click();
  // The preview shows the same name, so wait for the list: a reload before that would cut the save short.
  await page.getByRole('heading', { level: 1, name: 'Invoices', exact: true }).waitFor();
  await page.getByText(`${MARKER} imported`).first().waitFor();

  // A reload locks the app, which also proves that the records come back from storage.
  await page.reload();
  await page.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await page.keyboard.press('Enter');
  await menu.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByLabel('Search customer, number or notes').fill(MARKER);
  await page.getByText(`${MARKER} customer`).first().waitFor();
  await menu.getByRole('button', { name: 'Settings', exact: true }).click();
  await button('Lock now').first().click();
  await page.getByLabel('Passphrase', { exact: true }).waitFor();
}

/** Everything the browser has stored for the app, as text. Runs in the page. */
async function readStoredText() {
  const parts = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie];
  const add = (value) => {
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) parts.push(new TextDecoder('latin1').decode(value));
    else if (value && typeof value === 'object') Object.values(value).forEach(add);
    else parts.push(String(value));
  };
  let records = 0;
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((done, fail) => {
      const open = indexedDB.open(name);
      open.onsuccess = () => done(open.result);
      open.onerror = () => fail(new Error('Could not open the database'));
    });
    for (const store of db.objectStoreNames) {
      const rows = await new Promise((done) => {
        const all = db.transaction(store).objectStore(store).getAll();
        all.onsuccess = () => done(all.result);
      });
      records += rows.length;
      rows.forEach(add);
    }
    db.close();
  }
  return { records, text: parts.join('\n') };
}

/** Attempts every way of sending data, each to its own path. Runs in the page. */
async function tryToSend(target) {
  const attempts = [
    () => fetch(`${target}/fetch`, { method: 'POST', body: 'x', mode: 'no-cors' }),
    () => navigator.sendBeacon(`${target}/beacon`, 'x'),
    () => { const xhr = new XMLHttpRequest(); xhr.open('POST', `${target}/xhr`); xhr.send('x'); },
    () => new WebSocket(`${target.replace('http', 'ws')}/websocket`),
    () => new EventSource(`${target}/eventsource`),
    () => embed('img', { src: `${target}/image` }),
    () => embed('script', { src: `${target}/script` }),
    () => embed('link', { rel: 'stylesheet', href: `${target}/stylesheet` }),
    () => embed('iframe', { src: `${target}/iframe` }),
    () => embed('video', { src: `${target}/video` }),
    () => {
      embed('iframe', { name: 'form-target' });
      const form = embed('form', { action: `${target}/form`, method: 'POST', target: 'form-target' });
      form.submit();
    },
  ];
  function embed(tag, properties) {
    const element = Object.assign(document.createElement(tag), properties);
    document.body.append(element);
    return element;
  }
  for (const attempt of attempts) {
    try { await attempt(); } catch { /* Blocked, which is the point. */ }
  }
  return attempts.length;
}

if (!existsSync(join(dist, 'index.html'))) {
  console.error('There is no built app. Run "npm run build" first.');
  process.exit(1);
}

const arrived = { app: new Set(), comparison: new Set() };
let phase = 'app';
const app = await listen(serveApp);
const outsider = await listen((request, response) => {
  arrived[phase].add(request.url);
  response.writeHead(204).end();
});
outsider.server.on('upgrade', (request, socket) => {
  arrived[phase].add(request.url);
  socket.destroy();
});
const origin = `http://localhost:${app.port}`;
const target = `http://localhost:${outsider.port}`;
let browser;

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);

  const requests = [];
  const consoleText = [];
  const hasMarker = (text) => text.toLowerCase().includes(MARKER.toLowerCase());
  context.on('request', (request) => {
    requests.push({ method: request.method(), url: request.url(), body: request.postData() ?? '' });
  });
  page.on('websocket', (socket) => requests.push({ method: 'WEBSOCKET', url: socket.url(), body: '' }));
  page.on('console', (message) => consoleText.push(message.text()));
  page.on('pageerror', (error) => consoleText.push(`${error.message}\n${error.stack}`));

  await page.goto(origin);
  await useTheApp(page);

  const own = (url) => url.startsWith(`${origin}/`) || url.startsWith('data:') || url.startsWith(`blob:${origin}/`);
  for (const { method, url, body } of requests) {
    expect(own(url), `A request went to ${url.startsWith('http') ? new URL(url).host : 'another address'}.`);
    expect(method === 'GET' && !body && !url.includes('?'), `A ${method} request carried data.`);
    expect(!hasMarker(decodeURIComponent(url) + body), 'A request contained invoice data.');
  }
  expect(!hasMarker(consoleText.join('\n')), 'The console showed invoice data.');
  expect(!hasMarker(decodeURIComponent(page.url())), 'The address contained invoice data.');
  expect(!hasMarker(await page.title()), 'The page title contained invoice data.');
  const stored = await page.evaluate(readStoredText);
  expect(stored.records > 1, 'No stored records were found, so encryption could not be checked.');
  expect(!hasMarker(stored.text), 'Stored data contained readable invoice data or the passphrase.');
  const tourRequests = requests.length;

  await page.evaluate(tryToSend, target);
  await page.waitForTimeout(1500);
  arrived.app.forEach((path) => problems.push(`The app’s page could send data out: ${path.slice(1)}.`));

  phase = 'comparison';
  const comparison = await context.newPage();
  await comparison.goto(`${origin}/no-policy`);
  const ways = await comparison.evaluate(tryToSend, target);
  await comparison.waitForTimeout(1500);
  expect(
    arrived.comparison.size === ways,
    `Only ${arrived.comparison.size} of ${ways} attempts got through on the comparison page, so the blocking test is not reliable.`,
  );

  if (!problems.length) {
    console.log(`Browser network audit passed.
  ${tourRequests} requests while using the app, all of them loads of the app’s own files.
  ${stored.records} stored records, none readable. No invoice data in requests, address, title or console.
  ${ways} ways of sending data were tried and all were blocked. The same ${ways} worked on a page without the app’s policy.`);
  }
} catch (error) {
  problems.push(`The audit could not finish: ${error.message.split('\n')[0]}`);
} finally {
  await browser?.close();
  app.server.close();
  outsider.server.close();
}

if (problems.length) {
  console.error(`Browser network audit failed:\n${[...new Set(problems)].map((problem) => `  ${problem}`).join('\n')}`);
  process.exitCode = 1;
}
