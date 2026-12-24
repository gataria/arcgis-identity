/**
 * Test-side controls for the fake ArcGIS SDK. Each call plays the portal or the
 * user; assertions then look only at what a consumer of the module observes.
 */
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import esriConfig from './config.js';
import identityManager, {
  type FakeCredential,
  revokedRefreshTokens,
  SESSION_REFRESH_TOKEN,
} from './IdentityManager.js';

export { sessionRecord } from './IdentityManager.js';

async function settle() {
  // Let promise chains inside the provider (including the SDK's first dynamic
  // import) run, inside act() so React commits.
  //
  // Each setTimeout(0) is one event-loop turn: every pending promise
  // continuation runs before it fires. No fixed budget is exact: the SDK's
  // dynamic import goes through the test runner's module loader, whose file
  // I/O doesn't take a set number of turns, so a busy machine needs more.
  // Measured with every core busy (40 busy loops on 20 cores), 12 full runs
  // each: 10 turns failed 6, 20 failed 3, 50 failed none (2026-12-14, #26).
  // 50 roughly doubles the suite's time (1.3s to 2.4s). If tests start
  // failing or flaking after a provider change, or on a slower CI runner,
  // suspect this first.
  //
  // A fixed budget rather than waitFor() on purpose: tests also assert that
  // something did NOT happen (still `connecting`, no extra render), which
  // waitFor() would pass vacuously.
  await act(async () => {
    for (let tick = 0; tick < 50; tick += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

// The SDK modules vitest.config.ts aliases to this fake.
const SDK_MODULES = [
  '@arcgis/core/identity/IdentityManager.js',
  '@arcgis/core/identity/OAuthInfo.js',
  '@arcgis/core/config.js',
  '@arcgis/core/portal/Portal.js',
] as const;

export const arcgis = {
  reset() {
    // A failNextImport() that no test imported after must not leak into the next test.
    for (const module of SDK_MODULES) vi.doUnmock(module);
    identityManager.reset();
    esriConfig.portalUrl = 'https://www.arcgis.com';
  },

  esriConfig,

  /**
   * A valid session already exists (e.g. returning from the OAuth redirect).
   * Its record is in sessionStorage, or in localStorage if `persisted`.
   * `refreshesTo` is the token a refresh of the stored credential yields.
   * `expires` is the record's `expires`: the SDK doesn't restore a record
   * inside `OAuthInfo.minTimeUntilExpiration` of it, and starts sign-in instead.
   */
  hasStoredSession(
    token: string,
    { persisted = false, refreshesTo = null as string | null, expires = undefined as number | null | undefined } = {},
  ) {
    identityManager.storedToken = token;
    identityManager.storedRecordUnwritten = true;
    identityManager.storedIn = persisted ? localStorage : sessionStorage;
    identityManager.storedTokenRefreshesTo = refreshesTo;
    identityManager.storedExpires = expires;
  },

  /**
   * The next dynamic import of each SDK module fails, as when a code chunk
   * doesn't download on a bad network; a later import succeeds. Not SDK
   * behaviour but the browser's or the bundler's, and only where the failure
   * isn't kept:
   * - webpack's chunk loader forgets a failed chunk, so the next import loads
   *   it again (`loadingEnded` in webpack's `lib/web/JsonpChunkLoadingRuntimeModule.js`
   *   sets the chunk's `installedChunks` entry back to `undefined`).
   * - Native `import()`, as Vite's builds use: the HTML spec removes a failed
   *   fetch from the module map so a later import fetches again (whatwg/html
   *   #10327, merged 2026-07-15). Browsers that predate that change keep the
   *   failure until the page reloads; which versions ship it is unverified
   *   (#15). A module that fails to evaluate stays failed in every browser.
   */
  failNextImport(error: Error) {
    for (const module of SDK_MODULES) {
      vi.doMock(module, () => {
        vi.doUnmock(module);
        throw error;
      });
    }
  },

  /** The next refresh of the stored session's credential fails. */
  failNextRefresh(error: Error) {
    identityManager.refreshFailure = error;
  },

  /** The next `Portal` load fails, such as when the portal can't be reached. */
  failNextPortalLoad(error: Error) {
    identityManager.portalLoadFailure = error;
  },

  /**
   * The user completes the interactive sign-in the module started, optionally
   * ticking the portal's own "Keep me signed in" box.
   */
  async completeSignIn(token: string, { keepSignedIn = false } = {}) {
    const pending = identityManager.pending.shift();
    if (!pending) throw new Error('No sign-in is in progress');
    identityManager.saveSignInRecords(keepSignedIn);
    const credential = identityManager.addCredential(token, pending.url);
    credential.sessionRefreshToken = SESSION_REFRESH_TOKEN;
    pending.resolve(credential);
    await settle();
  },

  /**
   * From now on, requests the SDK makes to the portal while restoring a
   * session or loading a `Portal` wait until `answerPortalRequest()` answers
   * them, one at a time.
   * Lets a test act between them (see `restoreOrSignIn` in the fake).
   */
  holdPortalRequests() {
    identityManager.holdingPortalRequests = true;
  },

  /** The portal answers the oldest held request. */
  async answerPortalRequest() {
    const answer = identityManager.heldPortalRequests.shift();
    if (!answer) throw new Error('No portal request is held');
    answer();
    await settle();
  },

  /** Refresh tokens the SDK has revoked with the portal, oldest first. */
  get revokedRefreshTokens() {
    return revokedRefreshTokens;
  },

  /** Interactive sign-in fails (e.g. user aborted the popup). */
  async failSignIn(error: Error) {
    const pending = identityManager.pending.shift();
    if (!pending) throw new Error('No sign-in is in progress');
    pending.reject(error);
    await settle();
  },

  /** The SDK refreshes the token in the background. */
  async refreshTokenTo(token: string) {
    await act(async () => this.credential.setToken(token));
  },

  /** The SDK's credential loses its token (`token-change` to empty). */
  async clearToken() {
    await act(async () => this.credential.setToken(''));
  },

  get credential(): FakeCredential {
    const credential = identityManager.credentials.at(-1);
    if (!credential) throw new Error('No credential has been issued');
    return credential;
  },

  get requestedUrls() {
    return identityManager.requestedUrls;
  },

  get oAuthInfos() {
    return identityManager.oAuthInfos;
  },

  get signInInProgress() {
    return identityManager.pending.length > 0;
  },

  settle,
};
