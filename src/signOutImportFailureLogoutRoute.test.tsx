// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs signOut()'s SDK import to be the first in the file, and to fail.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

// #22: the case the issue calls most likely, a logout route calling signOut()
// as the app loads, before any provider has mounted, on a bad network.
it('signOut() before any provider mounts, whose SDK import fails, still ends the stored session', async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  arcgis.failNextImport(new Error('Failed to fetch dynamically imported module'));
  signOut();
  await arcgis.settle();

  render(
    <ArcGISIdentityProvider appId="app-123" fallback={({ status }) => <p>{status}</p>}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  await arcgis.settle();

  expect(screen.queryByText('protected')).toBeNull();
  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
});
