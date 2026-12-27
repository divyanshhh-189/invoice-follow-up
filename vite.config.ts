import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { workerSource } from './src/offline/worker';

/**
 * The production page ships the strict policy written in index.html.
 * The dev server needs an inline script and a local websocket for hot reload,
 * so the policy is relaxed there, and only for this computer.
 */
function relaxPolicyInDev(): Plugin {
  return {
    name: 'relax-policy-in-dev',
    apply: 'serve',
    transformIndexHtml(html, ctx) {
      if (!ctx.server) return html;
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
        .replace("connect-src 'none'", "connect-src 'self' ws://localhost:5281");
    },
  };
}

/** Writes dist/sw.js with the list of built files. A change to any of them gives a new version. */
function offlineWorker(): Plugin {
  return {
    name: 'offline-worker',
    apply: 'build',
    closeBundle() {
      const out = 'dist';
      const paths = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
        .map((entry) => join(entry.parentPath, entry.name))
        .sort();
      const hash = createHash('sha256');
      paths.forEach((path) => hash.update(path).update(readFileSync(path)));
      const files = paths.map((path) => `/${relative(out, path).split(sep).join('/')}`);
      writeFileSync(join(out, 'sw.js'), workerSource(files, hash.digest('hex').slice(0, 12)));
    },
  };
}

// Browser storage belongs to the exact address, so both ports are fixed.
export default defineConfig({
  plugins: [react(), relaxPolicyInDev(), offlineWorker()],
  build: { modulePreload: false, assetsInlineLimit: 0, target: 'es2022' },
  server: { host: 'localhost', port: 5281, strictPort: true },
  preview: { host: 'localhost', port: 5280, strictPort: true },
  test: { include: ['src/**/*.test.{ts,tsx}'], environment: 'node' },
});
