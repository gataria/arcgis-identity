// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs the provider's first SDK import in the file to fail.
import { act, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, useArcgisIdentity } from './index.js';

function Status() {
  const { status, refresh } = useArcgisIdentity();
  return (
    <button type="button" onClick={() => void refresh()}>
      {status}
    </button>
  );
}

// #13: e.g. a code chunk that didn't download on a bad network.
it('refresh() after a failed SDK import imports the SDK again and signs in', async () => {
  arcgis.failNextImport(new Error('Failed to fetch dynamically imported module'));
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={() => <Status />}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  await arcgis.settle();
  expect(screen.getByText('error')).toBeTruthy();

  await act(async () => screen.getByRole('button').click());
  await arcgis.settle();
  await arcgis.completeSignIn('token-1');

  expect(screen.getByText('protected')).toBeTruthy();
});
