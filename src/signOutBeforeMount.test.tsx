// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs signOut() to run before anything in the file has loaded it.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { SIGN_OUT_BEFORE_SDK } from './actions.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

// #30, #38: e.g. a /logout route calling signOut() as the app loads, before any
// provider has mounted.
it('signOut() before any provider mounts throws, and leaves the stored session to sign in', async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });

  expect(() => signOut()).toThrow(SIGN_OUT_BEFORE_SDK);
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={({ status }) => <p>{status}</p>}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  await arcgis.settle();

  expect(screen.getByText('protected')).toBeTruthy();
  expect(arcgis.revokedRefreshTokens).toEqual([]);
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').toContain('app-123');
});
