import { act, render, screen } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import {
  ArcGISIdentityProvider,
  type ArcGISIdentityStatus,
  refreshToken,
  useArcgisIdentity,
  useArcgisToken,
  useArcgisTokenValue,
} from './index.js';

const fallback = ({ status }: { status: ArcGISIdentityStatus; error?: Error }) => (
  <p data-testid="fallback">{status}</p>
);

describe('ArcGISIdentityProvider', () => {
  it('renders the fallback in "connecting", not children, while no credential exists', async () => {
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    expect(screen.getByTestId('fallback').textContent).toBe('connecting');
    expect(screen.queryByText('protected')).toBeNull();
  });

  it('renders children once a credential for the default portal exists', async () => {
    arcgis.hasStoredSession('token-1');

    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    expect(screen.getByText('protected')).toBeTruthy();
    expect(screen.queryByTestId('fallback')).toBeNull();
    expect(arcgis.requestedUrls).toEqual(['https://www.arcgis.com/sharing']);
    expect(arcgis.oAuthInfos).toEqual([
      expect.objectContaining({ appId: 'app-123', portalUrl: 'https://www.arcgis.com' }),
    ]);
  });

  it('requests the authorization-code flow (which yields a refresh token) unless overridden', async () => {
    const { unmount } = render(
      <ArcGISIdentityProvider appId="app-123">
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    expect(arcgis.oAuthInfos.at(-1)).toEqual(expect.objectContaining({ flowType: 'authorization-code' }));
    unmount();

    render(
      <ArcGISIdentityProvider appId="app-123" oauthOptions={{ flowType: 'auto' }}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    expect(arcgis.oAuthInfos.at(-1)).toEqual(expect.objectContaining({ flowType: 'auto' }));
  });

  it('points ArcGIS components at the provider portal', async () => {
    render(
      <ArcGISIdentityProvider appId="app-123" portalUrl="https://gis.example.org/portal">
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    expect(arcgis.esriConfig.portalUrl).toBe('https://gis.example.org/portal');
  });

  it('forwards OAuth options to the registered OAuthInfo', async () => {
    render(
      <ArcGISIdentityProvider appId="app-123" oauthOptions={{ popup: true, expiration: 120 }}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    expect(arcgis.oAuthInfos).toEqual([expect.objectContaining({ appId: 'app-123', popup: true, expiration: 120 })]);
  });

  it('signs the user in against a custom portal when none is stored', async () => {
    render(
      <ArcGISIdentityProvider appId="app-123" portalUrl="https://gis.example.org/portal" fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    expect(arcgis.signInInProgress).toBe(true);

    await arcgis.completeSignIn('token-1');

    expect(screen.getByText('protected')).toBeTruthy();
    expect(arcgis.requestedUrls.at(-1)).toBe('https://gis.example.org/portal/sharing');
  });

  it('warns when a second provider mounts, since the IdentityManager is page-wide', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <ArcGISIdentityProvider appId="app-123">
        <p>first</p>
      </ArcGISIdentityProvider>,
    );
    expect(warn).not.toHaveBeenCalled();

    render(
      <ArcGISIdentityProvider appId="app-456">
        <p>second</p>
      </ArcGISIdentityProvider>,
    );

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/one <ArcGISIdentityProvider>/));
  });

  it('does not warn for a single provider under StrictMode', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    arcgis.hasStoredSession('token-1');
    render(
      <StrictMode>
        <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
          <p>protected</p>
        </ArcGISIdentityProvider>
      </StrictMode>,
    );
    await arcgis.settle();

    expect(warn).not.toHaveBeenCalled();
    expect(screen.getByText('protected')).toBeTruthy();
  });

  it('goes to "error" and exposes the error when sign-in fails', async () => {
    const seen: { status: ArcGISIdentityStatus; error?: Error }[] = [];
    render(
      <ArcGISIdentityProvider
        appId="app-123"
        fallback={(state) => {
          seen.push(state);
          return null;
        }}
      >
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    const failure = new Error('identity-manager:user-aborted');
    await arcgis.failSignIn(failure);

    expect(seen.at(-1)).toEqual({ status: 'error', error: failure });
    expect(screen.queryByText('protected')).toBeNull();
  });

  it('goes to "signedOut" and unmounts children when the token is cleared', async () => {
    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    await arcgis.clearToken();

    expect(screen.getByTestId('fallback').textContent).toBe('signedOut');
    expect(screen.queryByText('protected')).toBeNull();
  });

  it('goes to "signedOut" when the credential is destroyed', async () => {
    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    await act(async () => arcgis.credential.destroy());

    expect(screen.getByTestId('fallback').textContent).toBe('signedOut');
  });

  // `appId` rather than `portalUrl`: once a portal credential exists, the fake
  // treats a second portal URL as a federated server and issues it a token silently.
  it('restarts sign-in with the new appId, and re-runs the gate, when appId changes after mount', async () => {
    arcgis.hasStoredSession('token-1');
    const authorize = vi.fn(async () => true);
    const { rerender } = render(
      <ArcGISIdentityProvider appId="app-123" authorize={authorize} fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    expect(screen.getByText('protected')).toBeTruthy();

    rerender(
      <ArcGISIdentityProvider appId="app-456" authorize={authorize} fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    expect(arcgis.oAuthInfos).toEqual([expect.objectContaining({ appId: 'app-456' })]);
    expect(arcgis.requestedUrls).toEqual(['https://www.arcgis.com/sharing', 'https://www.arcgis.com/sharing']);
    // The IdentityManager still holds a credential for the portal, so the
    // restart gets it back: same token, nothing issued to the new appId.
    expect(authorize).toHaveBeenCalledTimes(2);
    expect(authorize).toHaveBeenNthCalledWith(2, 'token-1');
    expect(screen.getByText('protected')).toBeTruthy();
  });
});

describe('useArcgisIdentity', () => {
  function SessionProbe() {
    const { status, signOut } = useArcgisIdentity();
    return (
      <button type="button" onClick={signOut}>
        {status}
      </button>
    );
  }

  it('exposes the status and a signOut action to children', async () => {
    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <SessionProbe />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    expect(screen.getByRole('button').textContent).toBe('authenticated');

    await act(async () => screen.getByRole('button').click());

    expect(screen.getByTestId('fallback').textContent).toBe('signedOut');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is available to the fallback, so the host can render session state there', async () => {
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={() => <SessionProbe />}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    expect(screen.getByRole('button').textContent).toBe('connecting');
  });

  it('throws when used outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<SessionProbe />)).toThrow(/ArcGISIdentityProvider/);
  });
});

describe('token access', () => {
  it('exposes the token through a stable ref that tracks refreshes without re-rendering', async () => {
    let renders = 0;
    let tokenRef: { readonly current: string } | undefined;
    function TokenProbe() {
      renders += 1;
      tokenRef = useArcgisToken();
      useArcgisIdentity();
      return <p>probe</p>;
    }

    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <TokenProbe />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    expect(tokenRef?.current).toBe('token-1');
    const rendersWhenAuthenticated = renders;

    await arcgis.refreshTokenTo('token-2');

    expect(tokenRef?.current).toBe('token-2');
    expect(renders).toBe(rendersWhenAuthenticated);
  });

  it('re-renders opt-in readers with the refreshed token value', async () => {
    function TokenValueProbe() {
      return <p data-testid="token">{useArcgisTokenValue()}</p>;
    }

    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <TokenValueProbe />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    expect(screen.getByTestId('token').textContent).toBe('token-1');

    await arcgis.refreshTokenTo('token-2');

    expect(screen.getByTestId('token').textContent).toBe('token-2');
  });

  it('still gives children a token while they unmount on sign-out', async () => {
    const readsOnUnmount: unknown[] = [];
    function TokenProbe() {
      const tokenRef = useArcgisToken();
      useEffect(
        () => () => {
          try {
            readsOnUnmount.push(tokenRef.current);
          } catch (error) {
            readsOnUnmount.push(error);
          }
        },
        [tokenRef],
      );
      return <p>probe</p>;
    }

    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <TokenProbe />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    await arcgis.clearToken();

    expect(screen.queryByText('probe')).toBeNull();
    expect(readsOnUnmount).toEqual(['token-1']);
  });

  it('throws on a stale read of the token ref after sign-out', async () => {
    let tokenRef: { readonly current: string } | undefined;
    function TokenProbe() {
      tokenRef = useArcgisToken();
      return <p>probe</p>;
    }

    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <TokenProbe />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    await arcgis.clearToken();

    expect(screen.queryByText('probe')).toBeNull();
    expect(() => tokenRef?.current).toThrow(/no ArcGIS token/i);
  });

  it('refreshes the token on demand from the hook and from the standalone action', async () => {
    let session: ReturnType<typeof useArcgisIdentity> | undefined;
    let tokenRef: { readonly current: string } | undefined;
    function Probe() {
      session = useArcgisIdentity();
      tokenRef = useArcgisToken();
      return null;
    }

    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" portalUrl="https://gis.example.org/portal" fallback={fallback}>
        <Probe />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    arcgis.credential.nextRefreshToken = 'token-2';
    await act(async () => expect(await session?.refresh()).toBe('token-2'));
    expect(tokenRef?.current).toBe('token-2');

    arcgis.credential.nextRefreshToken = 'token-3';
    await act(async () => expect(await refreshToken()).toBe('token-3'));
    expect(tokenRef?.current).toBe('token-3');
  });

  it('gets and refreshes a token for a federated server the user has not used yet', async () => {
    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    const serverToken = await refreshToken('https://gis.example.org/server/rest/services/Parcels/FeatureServer');

    expect(serverToken).toBe('token-1+server');
  });

  it('refresh() after sign-out signs the user back in', async () => {
    let session: ReturnType<typeof useArcgisIdentity> | undefined;
    function Probe() {
      session = useArcgisIdentity();
      return <p data-testid="status">{session.status}</p>;
    }
    arcgis.hasStoredSession('token-1');
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={() => <Probe />}>
        <Probe />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    await act(async () => session?.signOut());
    expect(screen.getByTestId('status').textContent).toBe('signedOut');

    await act(async () => void session?.refresh());
    await arcgis.settle();
    expect(screen.getByTestId('status').textContent).toBe('connecting');
    expect(arcgis.signInInProgress).toBe(true);

    await arcgis.completeSignIn('token-2');
    expect(screen.getByTestId('status').textContent).toBe('authenticated');
  });

  it('refresh() after signing out twice restores a session stored since (e.g. by another tab)', async () => {
    let session: ReturnType<typeof useArcgisIdentity> | undefined;
    function Probe() {
      session = useArcgisIdentity();
      return <p data-testid="status">{session.status}</p>;
    }
    arcgis.hasStoredSession('token-1', { persisted: true });
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={() => <Probe />}>
        <Probe />
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    await act(async () => session?.signOut());
    await act(async () => session?.signOut()); // e.g. a double click
    expect(screen.getByTestId('status').textContent).toBe('signedOut');

    arcgis.hasStoredSession('token-2', { persisted: true });
    await act(async () => void session?.refresh());
    await arcgis.settle();
    expect(screen.getByTestId('status').textContent).toBe('authenticated');
  });

  it('throws when the token hooks are used outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function RefProbe() {
      useArcgisToken();
      return null;
    }
    function ValueProbe() {
      useArcgisTokenValue();
      return null;
    }
    expect(() => render(<RefProbe />)).toThrow(/ArcGISIdentityProvider/);
    expect(() => render(<ValueProbe />)).toThrow(/ArcGISIdentityProvider/);
  });
});
