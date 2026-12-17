import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { env, hostUrls } from './env.js';

/**
 * The Next host app (next-host/), built by `bundler` and served with
 * `next start` at `url`. Each build goes to its own folder (`NEXT_DIST_DIR`,
 * read in next-host/next.config.ts), so the two builds don't overwrite each
 * other. Playwright starts its web servers one after another, so they never
 * build at once.
 */
function nextHost(bundler: 'turbopack' | 'webpack', url: string) {
  return {
    command: `npx next build${bundler === 'webpack' ? ' --webpack' : ''} && npx next start -p ${new URL(url).port}`,
    cwd: fileURLToPath(new URL('./next-host/', import.meta.url)),
    url,
    reuseExistingServer: false,
    timeout: 120_000, // building the host app with the SDK; a guess with headroom, as for Vite
    // Next puts only NEXT_PUBLIC_* variables in the browser bundle, at build
    // time, so the account never reaches the browser.
    env: {
      NEXT_DIST_DIR: `.next-${bundler}`,
      NEXT_PUBLIC_ARCGIS_APP_ID: env.appId,
      NEXT_PUBLIC_ARCGIS_PORTAL_URL: env.portalUrl,
      NEXT_TELEMETRY_DISABLED: '1',
    },
  };
}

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
  // The two Next projects open the Next host app's two builds and run only the
  // scenarios tagged @next-host. They run in Chromium alone: these scenarios
  // depend on which bundler built the host app, not on the browser, and fewer
  // runs mean fewer revoke requests.
  // `npm run test:portal` runs the chromium project; `npm run test:portal:loaders`
  // runs the other four, separately, so that one run doesn't send more revoke
  // requests than the portal accepts in a short time.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], baseURL: hostUrls.vite } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], baseURL: hostUrls.vite }, grep: /@every-browser/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'], baseURL: hostUrls.vite }, grep: /@every-browser/ },
    // e2e/portal.spec.ts tells the Next projects apart by their `next-` prefix.
    {
      name: 'next-turbopack',
      use: { ...devices['Desktop Chrome'], baseURL: hostUrls.nextTurbopack },
      grep: /@next-host/,
    },
    { name: 'next-webpack', use: { ...devices['Desktop Chrome'], baseURL: hostUrls.nextWebpack }, grep: /@next-host/ },
  ],
  webServer: [
    {
      // A production build, as host apps ship the package, not Vite's dev server.
      command: 'npx vite build && npx vite preview',
      cwd: fileURLToPath(new URL('./host/', import.meta.url)),
      url: hostUrls.vite,
      // Always build afresh, with this run's portal and app id.
      reuseExistingServer: false,
      timeout: 120_000, // building the host app with the SDK
      // Vite puts only VITE_* variables in the browser bundle, so the account
      // never reaches the browser. (Playwright passes its whole environment to
      // this command, account included.)
      env: { VITE_ARCGIS_APP_ID: env.appId, VITE_ARCGIS_PORTAL_URL: env.portalUrl },
    },
    nextHost('turbopack', hostUrls.nextTurbopack),
    nextHost('webpack', hostUrls.nextWebpack),
  ],
});
