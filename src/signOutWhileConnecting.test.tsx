// Its own file: sdk.ts caches the loaded SDK per module instance, and the first
// test needs signOut() to run before any provider in the file has loaded it.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { SIGN_OUT_BEFORE_RESTORE, SIGN_OUT_BEFORE_SDK } from './actions.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

function renderProvider() {
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={({ status }) => <p>{status}</p>}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
}

/** The stored session survived: nothing was revoked, its record is still in storage, and the user is signed in. */
function expectSessionKept() {
  expect(screen.getByText('protected')).toBeTruthy();
  expect(arcgis.revokedRefreshTokens).toEqual([]);
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').toContain('app-123');
}

// #10, #38: the provider is still loading the SDK.
it('signOut() while the provider is still loading the SDK throws, and sign-in goes on', async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  renderProvider();
  expect(screen.getByText('connecting')).toBeTruthy();

  expect(() => signOut()).toThrow(SIGN_OUT_BEFORE_SDK);
  await arcgis.settle();

  expectSessionKept();
});

// #36, #38: getCredential has read the stored session, but holds no credential
// until the portal answers its refresh-token exchange.
it("signOut() while getCredential exchanges the stored session's refresh token throws, and sign-in goes on", async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  arcgis.holdPortalRequests();
  renderProvider();
  await arcgis.settle();
  await arcgis.answerPortalRequest(); // the portal's server info

  expect(() => signOut()).toThrow(SIGN_OUT_BEFORE_RESTORE);
  await arcgis.answerPortalRequest(); // the refresh-token exchange
  await arcgis.answerPortalRequest(); // the Portal's load

  expectSessionKept();
});
