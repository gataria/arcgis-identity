// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs signOut() to run before any provider in the file has loaded it.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

// Known bug (fails today): destroy lands after getCredential resolves but before
// the provider attaches its `destroy` listener, so the provider goes on to
// `authenticated` with the destroyed credential's token (''). Fix ideas: end the
// session if the credential has no token after getCredential; treat '' as no
// token in the store; read activePortal inside signOut's `destroy`, not before.
// Flip `it.fails` to `it` with the fix.
it.fails('signOut() while the provider is still loading the SDK ends the session', async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={({ status }) => <p>{status}</p>}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  expect(screen.getByText('connecting')).toBeTruthy();

  signOut(); // the SDK import is still pending: signOut takes its async branch
  await arcgis.settle();

  expect(screen.queryByText('protected')).toBeNull();
  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
});
