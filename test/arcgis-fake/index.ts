/**
 * Test-side controls for the fake ArcGIS SDK. Each call plays the portal or the
 * user; assertions then look only at what a consumer of the module observes.
 */
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import esriConfig from './config.js';
import identityManager, { type FakeCredential } from './IdentityManager.js';

export { sessionRecord } from './IdentityManager.js';

async function settle() {
  // Let promise chains inside the provider (including the SDK's first dynamic
  // import) run, inside act() so React commits.
  //
  // Each setTimeout(0) is one event-loop turn: every pending promise
  // continuation runs before it fires. 10 turns is a safety margin, not a
  // measured count; it covers today's sign-in chain (import, getCredential,
  // refreshToken, authorize) with room to spare. If the chain grows and tests
  // start failing or flaking after a provider change, suspect this first.
  //
  // A fixed budget rather than waitFor() on purpose: tests also assert that
  // something did NOT happen (still `connecting`, no extra render), which
  // waitFor() would pass vacuously.
  await act(async () => {
    for (let tick = 0; tick < 10; tick += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

export const arcgis = {
  reset() {
    identityManager.reset();
    esriConfig.portalUrl = 'https://www.arcgis.com';
  },

  esriConfig,

  /**
   * A valid session already exists (e.g. returning from the OAuth redirect).
   * Its record is in sessionStorage, or in localStorage if `persisted`.
   * `refreshesTo` is the token a refresh of the stored credential yields.
   */
  hasStoredSession(token: string, { persisted = false, refreshesTo = null as string | null } = {}) {
    identityManager.storedToken = token;
    identityManager.storedIn = persisted ? localStorage : sessionStorage;
    identityManager.storedTokenRefreshesTo = refreshesTo;
  },

  /**
   * The next dynamic import of the SDK fails, as when a code chunk doesn't
   * download on a bad network; a later import succeeds. Not SDK behaviour but
   * the bundler's: a failed `import()` rejects, and the next one fetches again.
   * Only `config.js` fails, so `Promise.all` in the loader rejects all the same.
   */
  failNextImport(error: Error) {
    vi.doMock('@arcgis/core/config.js', () => {
      vi.doUnmock('@arcgis/core/config.js');
      throw error;
    });
  },

  /** The next refresh of the stored session's credential fails. */
  failNextRefresh(error: Error) {
    identityManager.refreshFailure = error;
  },

  /**
   * The user completes the interactive sign-in the module started, optionally
   * ticking the portal's own "Keep me signed in" box.
   */
  async completeSignIn(token: string, { keepSignedIn = false } = {}) {
    const pending = identityManager.pending.shift();
    if (!pending) throw new Error('No sign-in is in progress');
    identityManager.saveSignInRecords(keepSignedIn);
    pending.resolve(identityManager.addCredential(token, pending.url));
    await settle();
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
