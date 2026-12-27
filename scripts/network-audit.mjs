#!/usr/bin/env node
/**
 * Static network audit: reads the source and the built app, and fails if either could contact another computer.
 * Usage: node scripts/network-audit.mjs [project folder]     (build first, so that dist is covered)
 * scripts/network-audit-browser.mjs checks the same promise in a real browser.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const TEXT = new Set(['.html', '.css', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.svg', '.json', '.webmanifest']);

/** Browser features that can send data. The app needs none of them. */
const NETWORK_APIS = [
  ['fetch', /(?<![\w$.-])(?:(?:window|globalThis|self)\s*\.\s*)?fetch\s*\(/],
  ['XMLHttpRequest', /\bXMLHttpRequest\b/],
  ['WebSocket', /\bnew\s+(?:\w+\.)?WebSocket(?:Stream)?\b/],
  ['EventSource', /\bnew\s+(?:\w+\.)?EventSource\b/],
  ['WebTransport', /\bnew\s+(?:\w+\.)?WebTransport\b/],
  ['WebRTC', /\bRTCPeerConnection\b/],
  ['sendBeacon', /\bsendBeacon\b/],
  ['service worker', /\bserviceWorker\s*\.\s*register\b/],
  ['importScripts', /\bimportScripts\s*\(/],
];

/** Addresses that are only names or text, and are never requested. Exact prefixes, nothing broader. */
const INERT_URLS = [
  'http://www.w3.org/', // XML namespace names used by SVG and by React
  'https://react.dev/', // Help links inside React's error messages
  'http://c2pa.org/manifest', // XML namespace name in the origin details that some tools add to images
];
const URL_PATTERN = /(?:https?|wss?|ftp):\/\/[^\s"'`<>()\\]+/gi;
/** "//host.tld/..." in a place that loads files. */
const PROTOCOL_RELATIVE = /(?:src|href|action|data)\s*=\s*["']\/\/[^"']+|url\(\s*["']?\/\/[^)"']+/gi;

const WORKER_FILES = ['src/offline/worker.ts', 'dist/sw.js'];
const START_WORKER = /\bserviceWorker\s*\.\s*register\s*\(\s*(["'`])\/sw\.js\1\s*\)/g;

const REQUIRED_POLICY = { 'default-src': ["'none'", "'self'"], 'connect-src': ["'none'"], 'form-action': ["'none'"], 'object-src': ["'none'"] };
const LOCAL_SOURCES = /^('none'|'self'|data:|blob:|'(nonce|sha256|sha384|sha512)-.+')$/;

const findings = [];
const report = (file, line, problem) => findings.push(`${relative(root, file)}${line ? `:${line}` : ''}  ${problem}`);

function filesIn(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

/** Blanks out comments but keeps line numbers. Leaves "//" inside addresses alone. */
function withoutComments(text, extension) {
  const blank = (match) => match.replace(/[^\n]/g, ' ');
  if (extension === '.html' || extension === '.svg') return text.replace(/<!--[\s\S]*?-->/g, blank);
  if (extension === '.json' || extension === '.webmanifest') return text;
  const noBlocks = text.replace(/(^|[\s;{}(,])\/\*[\s\S]*?\*\//g, blank);
  return extension === '.css' ? noBlocks : noBlocks.replace(/(^|\s)\/\/.*$/gm, blank);
}

function scan(file) {
  const extension = extname(file);
  if (!TEXT.has(extension)) return;
  const text = withoutComments(readFileSync(file, 'utf8'), extension);
  const lineAt = (index) => text.slice(0, index).split('\n').length;
  // Offline use needs one worker: the one line that starts it, and `fetch` inside it. Nothing else is excused.
  const inWorker = WORKER_FILES.includes(relative(root, file).split('\\').join('/'));
  const checked = text.replace(START_WORKER, (match) => ' '.repeat(match.length));
  for (const [name, pattern] of NETWORK_APIS) {
    if (name === 'fetch' && inWorker) continue;
    for (const match of checked.matchAll(new RegExp(pattern, 'g'))) report(file, lineAt(match.index), `uses ${name}`);
  }
  for (const match of text.matchAll(URL_PATTERN)) {
    if (!INERT_URLS.some((prefix) => match[0].startsWith(prefix))) report(file, lineAt(match.index), `has the address ${match[0].slice(0, 80)}`);
  }
  for (const match of text.matchAll(PROTOCOL_RELATIVE)) report(file, lineAt(match.index), `loads from another host: ${match[0].slice(0, 80)}`);
}

function checkPolicy(file) {
  const tag = readFileSync(file, 'utf8').match(/<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/i)?.[0];
  const policy = tag?.match(/\bcontent=(?:"([^"]*)"|'([^']*)')/i);
  if (!policy) return report(file, 0, 'has no Content-Security-Policy');
  const directives = new Map((policy[1] ?? policy[2]).split(';').map((part) => part.trim().split(/\s+/))
    .filter(([name]) => name).map(([name, ...sources]) => [name.toLowerCase(), sources]));
  for (const [name, allowed] of Object.entries(REQUIRED_POLICY)) {
    const sources = directives.get(name) ?? (name === 'form-action' ? [] : directives.get('default-src') ?? []);
    if (sources.length !== 1 || !allowed.includes(sources[0])) report(file, 0, `policy: ${name} must be ${allowed.join(' or ')}`);
  }
  for (const [name, sources] of directives) {
    for (const source of sources) if (!LOCAL_SOURCES.test(source)) report(file, 0, `policy: ${name} allows ${source}`);
  }
}

const isTest = (file) => /(\.test\.[jt]sx?|test-utils\.ts)$/.test(file);
const page = join(root, 'index.html');
const built = join(root, 'dist', 'index.html');
const source = [page, ...filesIn(join(root, 'src')), ...filesIn(join(root, 'public'))].filter((file) => existsSync(file) && !isTest(file));
const output = filesIn(join(root, 'dist'));

[...source, ...output].forEach(scan);
for (const file of [page, built]) {
  if (existsSync(file)) checkPolicy(file);
  else report(file, 0, file === built ? 'is missing: run the build first' : 'is missing');
}

if (findings.length) {
  console.error(`Network audit failed with ${findings.length} finding${findings.length === 1 ? '' : 's'}:\n`);
  findings.forEach((finding) => console.error(`  ${finding}`));
  process.exitCode = 1;
} else {
  console.log(`Network audit passed. ${source.length} source files and ${output.length} built files: no network calls, no remote addresses, and a policy that blocks connections.`);
}
