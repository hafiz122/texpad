import { defineConfig } from '@playwright/test';

const baseURL = process.env.TEXPAD_TEST_URL || 'http://127.0.0.1:4173/texpad/';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 2,
  use: { baseURL, browserName: 'chromium', trace: 'retain-on-failure' },
  webServer: process.env.TEXPAD_TEST_URL ? undefined : {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
