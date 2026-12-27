import { describe, expect, it, vi } from 'vitest';
import { workerSource } from './worker';

type Handler = (event: any) => void;

function load(files: string[]) {
  const on: Record<string, Handler> = {};
  const stored = new Map<string, Map<string, string>>([['ifu-old', new Map()], ['someone-else', new Map()]]);
  const caches = {
    open: async (name: string) => {
      const cache = stored.get(name) ?? stored.set(name, new Map()).get(name)!;
      return {
        addAll: async (requests: { url: string }[]) => requests.forEach(({ url }) => cache.set(url, `cached ${url}`)),
        match: async (path: string) => cache.get(path),
      };
    },
    keys: async () => [...stored.keys()],
    delete: async (name: string) => stored.delete(name),
  };
  const fetch = vi.fn(async () => 'from network');
  class FakeRequest { constructor(public url: string) {} }
  new Function('self', 'caches', 'fetch', 'location', 'Request', workerSource(files, 'v1'))(
    { addEventListener: (type: string, handler: Handler) => { on[type] = handler; } },
    caches, fetch, { origin: 'https://app.example' }, FakeRequest,
  );
  const lifecycle = async (type: 'install' | 'activate') => {
    let work: Promise<unknown> = Promise.resolve();
    on[type]!({ waitUntil: (p: Promise<unknown>) => { work = p; } });
    await work;
  };
  const request = async (url: string, method = 'GET', mode = 'cors') => {
    let answer: Promise<unknown> | undefined;
    on.fetch!({ request: { url, method, mode }, respondWith: (p: Promise<unknown>) => { answer = p; } });
    return answer;
  };
  return { stored, lifecycle, request, fetch };
}

describe('offline worker', () => {
  const files = ['/index.html', '/assets/app.js'];

  it('saves the app files and drops only its own older copies', async () => {
    const w = load(files);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    expect([...w.stored.keys()].sort()).toEqual(['ifu-v1', 'someone-else']);
    expect([...w.stored.get('ifu-v1')!.keys()]).toEqual(files);
  });

  it('answers the page and its files from the saved copy', async () => {
    const w = load(files);
    await w.lifecycle('install');
    expect(await w.request('https://app.example/', 'GET', 'navigate')).toBe('cached /index.html');
    expect(await w.request('https://app.example/assets/app.js')).toBe('cached /assets/app.js');
    expect(w.fetch).not.toHaveBeenCalled();
  });

  it('leaves everything else alone', async () => {
    const w = load(files);
    await w.lifecycle('install');
    expect(await w.request('https://app.example/other')).toBeUndefined();
    expect(await w.request('https://elsewhere.example/assets/app.js')).toBeUndefined();
    expect(await w.request('https://app.example/assets/app.js', 'POST')).toBeUndefined();
  });
});
