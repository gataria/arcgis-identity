// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs signOut()'s SDK import to be the first in the file, and to fail.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

// #22: the owed sign-out ends only a stored session, never one the user
// signs in to afterwards (as with the popup flow, where the page stays).
it('after a signOut() whose SDK import failed, with no stored session, the user can sign in', async () => {
  arcgis.failNextImport(new Error('Failed to fetch dynamically imported module'));
  signOut(); // a logout route, before any provider has mounted
  await arcgis.settle();

  render(
    <ArcGISIdentityProvider appId="app-123" fallback={({ status }) => <p>{status}</p>}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  await arcgis.settle();
  await arcgis.completeSignIn('token-1');

  expect(screen.getByText('protected')).toBeTruthy();
});
