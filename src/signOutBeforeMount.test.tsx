// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs signOut()'s SDK import to be the first in the file.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

// #30: a logout route calling signOut() as the app loads, before any provider
// has mounted, and the SDK loads normally.
it('signOut() before any provider mounts ends the stored session', async () => {
  arcgis.hasStoredSession('token-1', { persisted: true });
  let childrenRendered = false;
  function Protected() {
    childrenRendered = true;
    return <p>protected</p>;
  }

  signOut();
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={({ status }) => <p>{status}</p>}>
      <Protected />
    </ArcGISIdentityProvider>,
  );
  await arcgis.settle();

  expect(screen.getByText('signedOut')).toBeTruthy();
  expect(childrenRendered).toBe(false);
  expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
  expect(sessionStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
});
