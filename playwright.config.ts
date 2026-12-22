import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/** Browser tests against the built site, a fake sync server and a fake Simplenote login. */
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'en-US',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
  ],
  webServer: {
    command: 'npx vite build --outDir test-results-site --logLevel error && node tests/e2e/server.ts',
    url: `http://localhost:${PORT}/`,
    env: {
      PORT: String(PORT),
      // The page's own address: the tests answer both from the test server.
      VITE_LOGIN_URL: `http://localhost:${PORT}/login`,
      VITE_SYNC_URL: `ws://localhost:${PORT}/sync`,
    },
    reuseExistingServer: false,
  },
});
