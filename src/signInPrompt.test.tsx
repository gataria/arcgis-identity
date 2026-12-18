import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { type ArcGISIdentityFallbackState, ArcGISIdentityProvider, signOut, useArcgisIdentity } from './index.js';

function Fallback({ status }: ArcGISIdentityFallbackState) {
  const { signIn, refresh } = useArcgisIdentity();
  return (
    <>
      <p data-testid="fallback">{status}</p>
      <button type="button" onClick={signIn}>
        Sign in
      </button>
      <button type="button" onClick={() => refresh()}>
        Check again
      </button>
    </>
  );
}

async function clickSignIn() {
  await act(async () => screen.getByRole('button', { name: 'Sign in' }).click());
  await arcgis.settle();
}

function renderProvider() {
  return render(
    <ArcGISIdentityProvider appId="app-123" signInPrompt="onRequest" fallback={(state) => <Fallback {...state} />}>
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
}

const status = () => screen.getByTestId('fallback').textContent;

describe('signInPrompt="onRequest" (#16)', () => {
  it('with no stored session, renders the fallback in "signInRequired" and starts no sign-in', async () => {
    renderProvider();
    await arcgis.settle();

    expect(status()).toBe('signInRequired');
    expect(arcgis.signInInProgress).toBe(false);
    expect(screen.queryByText('protected')).toBeNull();
  });

  it('signIn() from "signInRequired" starts interactive sign-in, which renders children once complete', async () => {
    renderProvider();
    await arcgis.settle();

    await clickSignIn();
    expect(status()).toBe('connecting');
    expect(arcgis.signInInProgress).toBe(true);

    await arcgis.completeSignIn('token-1');
    expect(screen.getByText('protected')).toBeTruthy();
  });

  it('a stored session still signs in without any click', async () => {
    arcgis.hasStoredSession('token-1');
    renderProvider();
    await arcgis.settle();

    expect(screen.getByText('protected')).toBeTruthy();
  });

  // #38: nothing is stored, so there is nothing to end.
  it('signOut() in "signInRequired" does nothing', async () => {
    renderProvider();
    await arcgis.settle();

    await act(async () => signOut());

    expect(status()).toBe('signInRequired');
    expect(arcgis.signInInProgress).toBe(false);
  });

  // The SDK holds the restored credential while checkSignInStatus asks the
  // portal about its token, so a signOut() then ends it.
  it("signOut() while checkSignInStatus checks a restored session's token ends the session", async () => {
    arcgis.hasStoredSession('token-1');
    arcgis.holdPortalRequests();
    renderProvider();
    await arcgis.settle();
    await arcgis.answerPortalRequest(); // the refresh-token exchange
    expect(status()).toBe('connecting');

    await act(async () => signOut());
    await arcgis.answerPortalRequest(); // the token check

    expect(status()).toBe('signedOut');
    expect(arcgis.revokedRefreshTokens).toEqual(['refresh-token']);
    expect(screen.queryByText('protected')).toBeNull();
  });

  it('signIn() from "signedOut" starts interactive sign-in at once', async () => {
    arcgis.hasStoredSession('token-1');
    renderProvider();
    await arcgis.settle();
    await act(async () => signOut());
    expect(status()).toBe('signedOut');

    await clickSignIn();

    expect(arcgis.signInInProgress).toBe(true);
  });

  it('signIn() from "error" (e.g. the user closed the popup) starts interactive sign-in again', async () => {
    renderProvider();
    await arcgis.settle();
    await clickSignIn();
    await arcgis.failSignIn(new Error('user-aborted'));
    expect(status()).toBe('error');

    await clickSignIn();

    expect(arcgis.signInInProgress).toBe(true);
  });

  it('signIn() does nothing while the user is signed in', async () => {
    arcgis.hasStoredSession('token-1');
    function SignInAgain() {
      const { signIn } = useArcgisIdentity();
      return (
        <button type="button" onClick={signIn}>
          Sign in
        </button>
      );
    }
    render(
      <ArcGISIdentityProvider appId="app-123" signInPrompt="onRequest">
        <SignInAgain />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    await clickSignIn();

    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(arcgis.signInInProgress).toBe(false);
  });

  it('refresh() from "signInRequired" checks for a stored session again, without starting sign-in', async () => {
    renderProvider();
    await arcgis.settle();

    await act(async () => screen.getByRole('button', { name: 'Check again' }).click());
    await arcgis.settle();

    expect(status()).toBe('signInRequired');
    expect(arcgis.signInInProgress).toBe(false);
  });
});
