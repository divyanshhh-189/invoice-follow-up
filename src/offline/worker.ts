/**
 * The offline worker, written as text so that the build can put the exact file list into it.
 * It saves the app's own files and answers requests for them. It never reads or sends records,
 * and every other request is left to the browser. Its `fetch` calls can only load this app's files.
 */
export function workerSource(files: string[], version: string): string {
  return `const CACHE = 'ifu-' + ${JSON.stringify(version)};
const FILES = ${JSON.stringify(files)};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(
    names.filter((name) => name.startsWith('ifu-') && name !== CACHE).map((name) => caches.delete(name)),
  )));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const path = request.mode === 'navigate' && url.pathname === '/' ? '/index.html' : url.pathname;
  if (!FILES.includes(path)) return;
  event.respondWith(caches.open(CACHE).then((cache) => cache.match(path)).then((saved) => saved || fetch(request)));
});
`;
}
