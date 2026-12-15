// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs signOut()'s SDK import to be the first in the file, and to fail.
import { act, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut, useArcgisIdentity } from './index.js';

function Status() {
  const { status, refresh } = useArcgisIdentity();
  return (
    <button type="button" onClick={() => void refresh()}>
      {status}
    </button>
  );
}

// #22: e.g. a logout route calling signOut() as the app loads, on a bad network.
it('signOut() whose SDK import fails still ends the stored session once the SDK loads', async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  arcgis.failNextImport(new Error('Failed to fetch dynamically imported module'));
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={() => <Status />}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  signOut(); // shares the provider's failing import
  await arcgis.settle();
  expect(screen.getByText('error')).toBeTruthy();

  await act(async () => screen.getByRole('button').click());
  await arcgis.settle();

  expect(screen.queryByText('protected')).toBeNull();
  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
});
