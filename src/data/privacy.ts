import { listAccounts } from './accounts';
import { readAll, readAllFiles } from './db';
import { SETTINGS_KEY } from './settings';
import type { PrivacyCheckItem, PrivacyCheckResult } from './types';

type Outcome = Pick<PrivacyCheckItem, 'status' | 'detail'>;
interface PolicyReport { hosts: string[]; problems: string[]; }

/** Policy keywords that can never reach another host. */
const LOCAL_SOURCES = /^('none'|'self'|data:|blob:|'unsafe-inline'|'(nonce|sha256|sha384|sha512)-.+')$/;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function hostOf(source: string): string {
  return source.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/.*$/, '');
}

/** Lists the ways a Content-Security-Policy would let this page send data out. */
function readPolicy(policy: string): PolicyReport {
  const directives = new Map<string, string[]>();
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources);
  }
  const hosts = new Set<string>();
  const problems: string[] = [];
  if (!directives.has('default-src')) problems.push('it has no default rule');
  for (const [name, sources] of directives) {
    const remote = sources.filter((source) => !LOCAL_SOURCES.test(source.toLowerCase()));
    remote.forEach((source) => hosts.add(hostOf(source)));
    if (remote.length) problems.push(`${name} allows ${remote.join(' ')}`);
  }
  const blocked = (sources: string[] | undefined) => sources?.length === 1 && sources[0]!.toLowerCase() === "'none'";
  // Even the server the app was loaded from must not receive data.
  if (!blocked(directives.get('connect-src') ?? directives.get('default-src'))) problems.push('connections are not fully blocked');
  if (!blocked(directives.get('form-action'))) problems.push('form submissions are not blocked');
  return { hosts: [...hosts], problems };
}

function checkPolicy(remote: Set<string>): Outcome {
  const tags = [...document.querySelectorAll<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]')];
  if (!tags.length) return { status: 'fail', detail: 'The page has no rule that blocks connections.' };
  // With several policies the browser enforces them all, so one strict policy is enough.
  const reports = tags.map((tag) => readPolicy(tag.content));
  const best = reports.reduce((a, b) => (b.problems.length < a.problems.length ? b : a));
  if (!best.problems.length) {
    return { status: 'pass', detail: 'The browser is told to block every connection and form submission from this page.' };
  }
  const outside = best.hosts.filter((host) => !LOOPBACK.test(host));
  outside.forEach((host) => remote.add(host));
  if (best.hosts.length && !outside.length) {
    return { status: 'warn', detail: 'This is the development version. It may talk to a development server on this computer.' };
  }
  return { status: 'fail', detail: `The page’s connection rule has gaps: ${best.problems.join('; ')}.` };
}

function checkLoaded(remote: Set<string>): Outcome {
  const embedded = [...document.querySelectorAll('[src], link[href], object[data], form[action]')]
    .flatMap((element) => ['src', 'href', 'data', 'action'].map((name) => element.getAttribute(name)));
  const loaded = performance.getEntriesByType('resource').map((entry) => entry.name);
  const hosts = new Set<string>();
  for (const address of [...embedded, ...loaded]) {
    if (!address) continue;
    const url = new URL(address, location.href);
    if (/^(https?|wss?):$/.test(url.protocol) && url.origin !== location.origin) hosts.add(url.host);
  }
  hosts.forEach((host) => remote.add(host));
  return hosts.size
    ? { status: 'fail', detail: `The page uses files from: ${[...hosts].join(', ')}.` }
    : { status: 'pass', detail: 'Everything this page has loaded came from the app itself.' };
}

async function checkStorage(): Promise<Outcome> {
  const accounts = await listAccounts();
  if (!accounts.length) return { status: 'pass', detail: 'No account is stored in this browser.' };
  const records = (await Promise.all(accounts.flatMap(({ id }) => [readAll(id).then((stored) => stored.records), readAllFiles(id)]))).flat();
  const encrypted = records.every((record) => (
    Object.keys(record).sort().join() === 'data,id,iv' && record.data instanceof ArrayBuffer && record.iv instanceof Uint8Array
  ));
  return encrypted
    ? { status: 'pass', detail: `All ${records.length} stored records and files are encrypted. Only their number and size, and the account names, can be seen.` }
    : { status: 'fail', detail: 'At least one stored record is not encrypted.' };
}

function checkOtherStorage(): Outcome {
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
  const extra = keys.some((key) => key !== SETTINGS_KEY) || sessionStorage.length > 0 || document.cookie !== '';
  return extra
    ? { status: 'warn', detail: 'Something else is stored at this address, perhaps by another app that used it. This app did not store it.' }
    : { status: 'pass', detail: 'Outside the encrypted records, only the choices for theme, locking, reminders, shortcuts and alerts are stored. There are no cookies.' };
}

function checkAddress(): Outcome {
  return location.search
    ? { status: 'fail', detail: 'The page address carries extra text, which browsers keep in their history.' }
    : { status: 'pass', detail: 'The page address holds no search text.' };
}

/** Looks at the running page rather than at a list of claims. It never makes a request itself. */
export async function runPrivacyCheck(): Promise<PrivacyCheckResult> {
  const remote = new Set<string>();
  const run = async (id: string, label: string, check: () => Outcome | Promise<Outcome>): Promise<PrivacyCheckItem> => {
    try {
      return { id, label, ...await check() };
    } catch {
      return { id, label, status: 'fail', detail: 'This could not be checked.' };
    }
  };
  const checks = [
    await run('policy', 'Connections are blocked', () => checkPolicy(remote)),
    await run('loaded', 'No remote files', () => checkLoaded(remote)),
    await run('storage', 'Records are encrypted', checkStorage),
    await run('other-storage', 'Nothing else is stored', checkOtherStorage),
    await run('address', 'The address is clean', checkAddress),
  ];
  return {
    ok: checks.every((check) => check.status !== 'fail'),
    checkedAt: new Date().toISOString(),
    remoteEndpoints: [...remote],
    checks,
  };
}

export async function isStoragePersistent(): Promise<boolean> {
  return await navigator.storage?.persisted?.() ?? false;
}

export async function requestPersistentStorage(): Promise<boolean> {
  return await navigator.storage?.persist?.() ?? false;
}
