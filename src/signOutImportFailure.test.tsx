// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs the provider's first SDK import in the file to fail.
import { act, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { SIGN_OUT_BEFORE_SDK } from './actions.js';
import { ArcGISIdentityProvider, signOut, useArcgisIdentity } from './index.js';

function Status() {
  const { status, refresh } = useArcgisIdentity();
  return (
    <button type="button" onClick={() => void refresh()}>
      {status}
    </button>
  );
}

// #22, #38: e.g. a sign-out on a bad network, where the SDK never loaded.
it('signOut() in "error" after a failed SDK import throws; once refresh() restores the session, it signs out', async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  arcgis.failNextImport(new Error('Failed to fetch dynamically imported module'));
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={() => <Status />}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  await arcgis.settle();
  expect(screen.getByText('error')).toBeTruthy();

  expect(() => signOut()).toThrow(SIGN_OUT_BEFORE_SDK);
  await act(async () => screen.getByRole('button').click());
  await arcgis.settle();
  expect(screen.getByText('protected')).toBeTruthy();

  await act(async () => signOut());

  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(arcgis.revokedRefreshTokens).toEqual(['refresh-token']);
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
});
