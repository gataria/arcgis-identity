// Its own file: sdk.ts caches the loaded SDK per module instance, and the first
// test needs signOut() to run before any provider in the file has loaded it.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

/** Renders the provider; the returned function says whether `children` ever rendered. */
function renderProvider(): () => boolean {
  let childrenRendered = false;
  function Protected() {
    childrenRendered = true;
    return <p>protected</p>;
  }
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={({ status }) => <p>{status}</p>}>
      <Protected />
    </ArcGISIdentityProvider>,
  );
  return () => childrenRendered;
}

// #10, #36: signOut's destroy runs once the SDK import lands, just after the
// provider has called getCredential, which is still waiting for the portal
// before it reads the stored session.
it('signOut() while the provider is still loading the SDK ends the session', async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  const childrenRendered = renderProvider();
  expect(screen.getByText('connecting')).toBeTruthy();

  signOut(); // the SDK import is still pending: signOut takes its async branch
  await arcgis.settle();

  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(childrenRendered()).toBe(false);
  expect(arcgis.revokedRefreshTokens).toEqual(['refresh-token']);
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
});

// #36: getCredential has read the stored session, but holds no credential
// until the portal answers its refresh-token exchange.
it("signOut() while getCredential exchanges the stored session's refresh token ends the session", async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  arcgis.holdPortalRequests();
  const childrenRendered = renderProvider();
  await arcgis.settle();
  await arcgis.answerPortalRequest(); // the portal's server info

  signOut();
  await arcgis.answerPortalRequest(); // the refresh-token exchange

  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(childrenRendered()).toBe(false);
  expect(arcgis.revokedRefreshTokens).toEqual(['refresh-token']);
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
});
