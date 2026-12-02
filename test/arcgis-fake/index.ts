/**
 * Test-side controls for the fake ArcGIS SDK. Each call plays the portal or the
 * user; assertions then look only at what a consumer of the module observes.
 */
import { act } from '@testing-library/react';
import identityManager, { type FakeCredential } from './IdentityManager.js';

async function settle() {
  // Let promise chains inside the provider run, inside act() so React commits.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

export const arcgis = {
  reset() {
    identityManager.reset();
  },

  /** A valid session already exists (e.g. returning from the OAuth redirect). */
  hasStoredSession(token: string) {
    identityManager.storedToken = token;
  },

  /** The user completes the interactive sign-in the module started. */
  async completeSignIn(token: string) {
    const pending = identityManager.pending.shift();
    if (!pending) throw new Error('No sign-in is in progress');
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
