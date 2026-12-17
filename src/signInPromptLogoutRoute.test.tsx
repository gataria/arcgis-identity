// Its own file: sdk.ts caches the loaded SDK per module instance, and this test
// needs signOut()'s SDK import to be the first in the file, so that the
// sign-out is owed.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

// #16's comment: a user opens a /logout route while already signed out. With
// `signInPrompt="onRequest"`, the route shows its own page instead of sending
// the user to the portal's sign-in page.
it('signOut() before the provider mounts, with no stored session, lands in "signInRequired"', async () => {
  signOut();
  render(
    <ArcGISIdentityProvider appId="app-123" signInPrompt="onRequest" fallback={({ status }) => <p>{status}</p>}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  await arcgis.settle();

  expect(screen.getByText('signInRequired')).toBeTruthy();
  expect(arcgis.signInInProgress).toBe(false);
});
