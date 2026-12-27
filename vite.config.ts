import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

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

// Browser storage belongs to the exact address, so both ports are fixed.
export default defineConfig({
  plugins: [react(), relaxPolicyInDev()],
  build: { modulePreload: false, assetsInlineLimit: 0, target: 'es2022' },
  server: { host: 'localhost', port: 5281, strictPort: true },
  preview: { host: 'localhost', port: 5280, strictPort: true },
  test: { include: ['src/**/*.test.{ts,tsx}'], environment: 'node' },
});
