/** Run with: node --test scripts/ */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'network-audit.mjs');
const folders = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true })));

const POLICY = "default-src 'none'; script-src 'self'; connect-src 'none'; form-action 'none'";
const page = (policy = POLICY, body = '') => `<meta http-equiv="Content-Security-Policy" content="${policy}">${body}`;

function audit(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'network-audit-'));
  folders.push(root);
  const all = { 'index.html': page(), 'dist/index.html': page(), 'src/main.ts': 'export const ok = 1;', ...files };
  for (const [name, text] of Object.entries(all)) {
    if (text === null) continue;
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
  return { status, text: stdout + stderr };
}

test('passes a clean app, with comments, namespaces and mailto links', () => {
  const result = audit({
    'src/main.ts': '// see https://example.com/docs\n/* fetch("x") */\nconst ns = "http://www.w3.org/2000/svg"; prefetch(); db.fetch();\nlocation.href = "mailto:a@example.com";',
  });
  assert.equal(result.status, 0, result.text);
});

test('passes the offline worker and the one line that starts it', () => {
  const result = audit({
    'src/offline/register.ts': "navigator.serviceWorker.register('/sw.js');",
    'src/offline/worker.ts': 'export const s = `fetch(event.request)`;',
    'dist/sw.js': 'fetch(event.request)',
    'dist/assets/a.js': 'navigator.serviceWorker.register(`/sw.js`)',
  });
  assert.equal(result.status, 0, result.text);
});

for (const [name, files, expected] of [
  ['another worker', { 'src/a.ts': "navigator.serviceWorker.register('/other.js')" }, /uses service worker/],
  ['another network call in the worker', { 'dist/sw.js': 'navigator.sendBeacon("/x")' }, /uses sendBeacon/],
  ['a remote address in the worker', { 'dist/sw.js': 'fetch("https://api.example.com")' }, /api\.example\.com/],
  ['fetch', { 'src/a.ts': '\nawait fetch("/api");' }, /src\/a\.ts:2 {2}uses fetch/],
  ['window.fetch', { 'src/a.ts': 'window.fetch(url)' }, /uses fetch/],
  ['sendBeacon in the build', { 'dist/assets/a.js': 'navigator.sendBeacon("/x")' }, /uses sendBeacon/],
  ['WebSocket', { 'src/a.ts': 'new WebSocket(u)' }, /uses WebSocket/],
  ['a remote address', { 'src/a.css': '@import "https://fonts.example.com/x.css";' }, /has the address https:\/\/fonts/],
  ['an address after code on a line', { 'src/a.ts': 'const u = "https://api.example.com"; // note' }, /api\.example\.com/],
  ['a protocol-relative script', { 'dist/index.html': page(POLICY, '<script src="//cdn.example.com/a.js"></script>') }, /another host/],
  ['no policy', { 'dist/index.html': '<p>hi</p>' }, /dist\/index\.html {2}has no Content-Security-Policy/],
  ['connect-src self', { 'dist/index.html': page(POLICY.replace("connect-src 'none'", "connect-src 'self'")) }, /connect-src must be 'none'/],
  ['no form-action', { 'dist/index.html': page("default-src 'none'") }, /form-action must be/],
  ['a remote policy source', { 'index.html': page(`${POLICY}; img-src *`) }, /img-src allows \*/],
  ['no build', { 'dist/index.html': null }, /run the build first/],
]) {
  test(`fails on ${name}`, () => {
    const result = audit(files);
    assert.equal(result.status, 1, result.text);
    assert.match(result.text, expected);
  });
}
