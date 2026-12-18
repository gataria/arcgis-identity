import { render, screen } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { describe, expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, signOut } from './index.js';

// The README's recipe for a /logout route (#38): the provider with
// `signInPrompt="onRequest"` and no `authorize`, and `children` that call
// signOut() once they mount.
let signOuts = 0;
function SignOut() {
  useEffect(() => {
    signOuts += 1;
    signOut();
  }, []);
  return null;
}

const logoutRoute = (
  <ArcGISIdentityProvider appId="app-123" signInPrompt="onRequest" fallback={({ status }) => <p>{status}</p>}>
    <SignOut />
  </ArcGISIdentityProvider>
);

describe('a /logout route', () => {
  // #16: a user opens /logout while already signed out. It shows the route's
  // own page instead of sending the user to the portal's sign-in page.
  it('with no stored session, lands in "signInRequired"', async () => {
    render(logoutRoute);
    await arcgis.settle();

    expect(screen.getByText('signInRequired')).toBeTruthy();
    expect(arcgis.signInInProgress).toBe(false);
  });

  it('with a stored session, ends it', async () => {
    arcgis.hasStoredSession('token-1', { persisted: true });
    render(logoutRoute);
    await arcgis.settle();

    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(arcgis.revokedRefreshTokens).toEqual(['refresh-token']);
    expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
  });

  // StrictMode runs the effect twice: the second signOut() finds the session
  // already ended, and must not throw.
  it('under StrictMode, ends a stored session', async () => {
    arcgis.hasStoredSession('token-1', { persisted: true });
    signOuts = 0;
    render(<StrictMode>{logoutRoute}</StrictMode>);
    await arcgis.settle();

    expect(signOuts).toBe(2);
    expect(screen.getByText('signedOut')).toBeTruthy();
    expect(arcgis.revokedRefreshTokens).toEqual(['refresh-token']);
    expect(localStorage.getItem('esriJSAPIOAuth') ?? '').not.toContain('app-123');
  });
});
