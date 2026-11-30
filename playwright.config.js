import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 180000,
  expect: { timeout: 60000 },
  use: {
    baseURL: 'http://127.0.0.1:5233',
    viewport: { width: 900, height: 600 },
    deviceScaleFactor: 1,
  },
  webServer: {
    command: 'npx vite preview --port 5233 --strictPort',
    url: 'http://127.0.0.1:5233',
    reuseExistingServer: true,
    timeout: 120000,
  },
});
