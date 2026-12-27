import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as data from './index';
import { memoryStorage } from './test-utils';

const STRICT = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

function stubPage({ csp = STRICT as string | null, elements = [] as string[], loaded = [] as string[], search = '' } = {}) {
  vi.stubGlobal('location', { origin: 'http://localhost:5280', href: `http://localhost:5280/${search}`, search, hash: '' });
  vi.stubGlobal('document', {
    cookie: '',
    querySelectorAll: (selector: string) => (selector.startsWith('meta')
      ? (csp === null ? [] : [{ content: csp }])
      : elements.map((url) => ({ getAttribute: (name: string) => (name === 'src' ? url : null) }))),
  });
  vi.stubGlobal('performance', { ...performance, getEntriesByType: () => loaded.map((name) => ({ name })) });
}
const failed = (result: Awaited<ReturnType<typeof data.runPrivacyCheck>>) => (
  result.checks.filter((check) => check.status === 'fail').map((check) => check.id)
);

beforeEach(async () => {
  data.lock();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
});
afterEach(() => vi.unstubAllGlobals());

it('passes for the app as shipped, with an encrypted workspace', async () => {
  stubPage({ loaded: ['http://localhost:5280/assets/index.js', 'data:image/png;base64,AA'] });
  await data.createVault('correct horse battery', { withSamples: true });
  const result = await data.runPrivacyCheck();
  expect(failed(result)).toEqual([]);
  expect(result).toMatchObject({ ok: true, remoteEndpoints: [] });
});

it.each([
  ['no policy', null, []],
  ['an open connect-src', STRICT.replace("connect-src 'none'", 'connect-src https://api.example.com'), ['api.example.com']],
  ['connect-src to its own server', STRICT.replace("connect-src 'none'", "connect-src 'self'"), []],
  ['a missing connect-src falling back to self', "default-src 'self'; form-action 'none'", []],
  ['a script host', STRICT.replace("script-src 'self'", "script-src 'self' cdn.example.com"), ['cdn.example.com']],
  ['any host', STRICT.replace("img-src 'self'", 'img-src *'), ['*']],
  ['a missing form-action', STRICT.replace("form-action 'none'; ", ''), []],
])('fails with %s', async (_name, csp, endpoints) => {
  stubPage({ csp });
  const result = await data.runPrivacyCheck();
  expect(failed(result)).toEqual(['policy']);
  expect(result).toMatchObject({ ok: false, remoteEndpoints: endpoints });
});

it('only warns about the local development server', async () => {
  stubPage({ csp: STRICT.replace("connect-src 'none'", "connect-src 'self' ws://localhost:5281") });
  const result = await data.runPrivacyCheck();
  expect(failed(result)).toEqual([]);
  expect(result.checks.find((check) => check.id === 'policy')?.status).toBe('warn');
});

it('fails when something was loaded or embedded from another host', async () => {
  stubPage({ loaded: ['https://fonts.example.com/a.woff2'], elements: ['https://track.example.com/p.gif'] });
  const result = await data.runPrivacyCheck();
  expect(failed(result)).toEqual(['loaded']);
  expect(result.remoteEndpoints.sort()).toEqual(['fonts.example.com', 'track.example.com']);
});

it('fails when a stored record is readable', async () => {
  stubPage();
  await data.createVault('correct horse battery');
  await new Promise<void>((resolve) => {
    const open = indexedDB.open(`invoice-follow-up.${data.currentAccountId()}`);
    open.onsuccess = () => {
      const tx = open.result.transaction('records', 'readwrite');
      tx.objectStore('records').put({ id: 'x', customerName: 'Readable' });
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  });
  expect(failed(await data.runPrivacyCheck())).toEqual(['storage']);
});

it('fails when the address carries a query', async () => {
  stubPage({ search: '?q=marrow' });
  const result = await data.runPrivacyCheck();
  expect(failed(result)).toEqual(['address']);
  expect(JSON.stringify(result)).not.toContain('marrow');
});
