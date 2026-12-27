import { defineConfig, devices } from '@playwright/test';

// Runs against the built app, so the strict production security policy is in force.
export default defineConfig({
  testDir: 'tests',
  workers: 3,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5280',
    locale: 'en-GB',
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/ },
  ],
  webServer: { command: 'npm run build && npx vite preview', url: 'http://localhost:5280', reuseExistingServer: true },
});
