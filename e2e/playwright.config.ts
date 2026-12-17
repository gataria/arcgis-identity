import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { env, hostUrl } from './env.js';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: 'test-results',
  // One test account: scenarios run one after another, so the portal sees one
  // sign-in at a time.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // The timeouts below are guesses with headroom, not measurements: the check
  // had not run against a portal when they were set. If a run times out on a
  // slow portal or network, raise the one the error names. For scale: a run on
  // an ArcGIS Enterprise portal in December 2026 took about 2–3 s per scenario.
  timeout: 120_000, // a whole scenario
  expect: { timeout: 30_000 }, // e.g. waiting for the provider's status
  reporter: 'list',
  use: {
    baseURL: hostUrl,
    navigationTimeout: 30_000, // e.g. to the portal's sign-in page and back
    actionTimeout: 15_000, // e.g. finding a sign-in form field
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  // Firefox and WebKit run only the scenarios tagged @every-browser, the ones
  // whose outcome depends on the browser. Running the rest there would sign the
  // test account in and out again with no new coverage, and the portal limits
  // how often tokens can be revoked (see README, "Real-portal check").
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grep: /@every-browser/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grep: /@every-browser/ },
  ],
  webServer: {
    // A production build, as host apps ship the package, not Vite's dev server.
    command: 'npx vite build && npx vite preview',
    cwd: fileURLToPath(new URL('./host/', import.meta.url)),
    url: hostUrl,
    // Always build afresh, with this run's portal and app id.
    reuseExistingServer: false,
    timeout: 120_000, // building the host app with the SDK
    // Vite puts only VITE_* variables in the browser bundle, so the account
    // never reaches the browser. (Playwright passes its whole environment to
    // this command, account included.)
    env: { VITE_ARCGIS_APP_ID: env.appId, VITE_ARCGIS_PORTAL_URL: env.portalUrl },
  },
});
