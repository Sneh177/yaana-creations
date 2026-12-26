import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

if (existsSync('.env')) process.loadEnvFile('.env');
// The browser tests leave bills behind that can never be deleted, so they have their own database, port and build folder: the shop on port 3000 stays clean.
const db = new URL(process.env.DATABASE_URL!);
db.pathname = '/yaana_e2e';
process.env.DATABASE_URL = db.href;
const site = 'http://localhost:3100';

// Uses the Microsoft Edge already installed on Windows — no browser download.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: site, channel: 'msedge', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: { width: 1440, height: 900 } }, grepInvert: /@phone/ },
    { name: 'phone', use: { channel: 'msedge', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, grep: /@phone/ },
  ],
  webServer: { command: 'npx next dev -p 3100', env: { NEXT_DIST_DIR: '.next-e2e' }, url: `${site}/api/health`, reuseExistingServer: true, timeout: 120_000 },
});
