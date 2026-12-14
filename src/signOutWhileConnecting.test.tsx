// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs signOut() to run before any provider in the file has loaded it.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

// #10: signOut's destroy lands after getCredential resolves but before the
// provider attaches its `destroy` listener, so only the provider's own check
// that the credential still holds a token can see it.
it('signOut() while the provider is still loading the SDK ends the session', async () => {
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
  // The SDK deletes this record itself (it restored the session from here), so
  // this does not test that signOut() reads the active portal late; see #15.
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
});
