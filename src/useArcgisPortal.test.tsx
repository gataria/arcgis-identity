import type Portal from '@arcgis/core/portal/Portal.js';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import {
  type ArcGISIdentityFallbackState,
  ArcGISIdentityProvider,
  type ArcGISIdentityProviderProps,
  type ArcGISIdentitySession,
  signOut,
  useArcgisIdentity,
  useArcgisPortal,
  useArcgisTokenValue,
} from './index.js';

/** Every `Portal` the hook returned, one per render of `Profile`. */
let portals: Portal[];
let session: ArcGISIdentitySession;

beforeEach(() => {
  portals = [];
});

function Profile() {
  const portal = useArcgisPortal();
  portals.push(portal);
  return <p>{portal.user?.username}</p>;
}

function Fallback({ status, error }: ArcGISIdentityFallbackState) {
  session = useArcgisIdentity();
  return <p data-testid="fallback">{error ? `${status}: ${error.message}` : status}</p>;
}

function app(props: Partial<ArcGISIdentityProviderProps> = {}) {
  return (
    <ArcGISIdentityProvider appId="app-123" fallback={(state) => <Fallback {...state} />} {...props}>
      {props.children ?? <Profile />}
    </ArcGISIdentityProvider>
  );
}

const fallbackText = () => screen.getByTestId('fallback').textContent;

describe('useArcgisPortal (#53)', () => {
  it("gives children a loaded Portal for the provider's portal, with the signed-in user", async () => {
    arcgis.hasStoredSession('token-1');
    render(app({ portalUrl: 'https://gis.example.org/portal' }));
    await arcgis.settle();

    expect(screen.getByText('test-user')).toBeTruthy();
    expect(portals.at(-1)?.url).toBe('https://gis.example.org/portal');
  });

  /** Renders with a stored session, and holds the provider's `Portal` load. */
  async function renderWithHeldLoad(props: Partial<ArcGISIdentityProviderProps> = {}) {
    arcgis.hasStoredSession('token-1');
    arcgis.holdPortalRequests();
    render(app(props));
    await arcgis.settle();
    await arcgis.answerPortalRequest(); // the portal's server info
    await arcgis.answerPortalRequest(); // the refresh-token exchange
  }

  it('holds children in "connecting", and the policy back, until the Portal has loaded', async () => {
    const authorize = vi.fn(async () => true);
    await renderWithHeldLoad({ authorize });

    expect(fallbackText()).toBe('connecting');
    expect(authorize).not.toHaveBeenCalled();

    await arcgis.answerPortalRequest(); // the Portal's load

    expect(authorize).toHaveBeenCalledExactlyOnceWith('token-1');
    expect(screen.getByText('test-user')).toBeTruthy();
  });

  it('signOut() while the Portal loads ends the session, and the policy never runs', async () => {
    const authorize = vi.fn(async () => true);
    await renderWithHeldLoad({ authorize });

    await act(async () => signOut());
    await arcgis.answerPortalRequest(); // the Portal's load

    expect(fallbackText()).toBe('signedOut');
    expect(authorize).not.toHaveBeenCalled();
    expect(portals).toEqual([]);
    expect(arcgis.revokedRefreshTokens).toEqual(['refresh-token']);
  });

  it('a token refreshed while the Portal loads is the one the policy gets', async () => {
    const authorize = vi.fn(async () => true);
    await renderWithHeldLoad({ authorize });

    await arcgis.refreshTokenTo('token-2');
    await arcgis.answerPortalRequest(); // the Portal's load

    expect(authorize).toHaveBeenCalledExactlyOnceWith('token-2');
  });

  it('a failed load gives "error" with its error, and refresh() loads a new Portal', async () => {
    arcgis.hasStoredSession('token-1');
    arcgis.failNextPortalLoad(new Error('portal unreachable'));
    render(app());
    await arcgis.settle();
    expect(fallbackText()).toBe('error: portal unreachable');

    await act(async () => void session.refresh());
    await arcgis.settle();

    expect(screen.getByText('test-user')).toBeTruthy();
  });

  // The user has signed in by then, so the SDK holds a credential to end.
  it('signOut() in "error" from a failed load ends the session', async () => {
    arcgis.hasStoredSession('token-1');
    arcgis.failNextPortalLoad(new Error('portal unreachable'));
    render(app());
    await arcgis.settle();

    await act(async () => signOut());

    expect(fallbackText()).toBe('signedOut');
    expect(arcgis.revokedRefreshTokens).toEqual(['refresh-token']);
  });

  it('keeps the same Portal across token refreshes, without re-rendering', async () => {
    arcgis.hasStoredSession('token-1');
    render(app());
    await arcgis.settle();
    const before = [...portals];

    await arcgis.refreshTokenTo('token-2');

    expect(portals).toEqual(before);
  });

  it('gives a new Portal after sign-out and sign-in again', async () => {
    arcgis.hasStoredSession('token-1');
    render(app());
    await arcgis.settle();
    const first = portals.at(-1);
    await act(async () => signOut());
    await act(async () => void session.refresh());
    await arcgis.settle();

    await arcgis.completeSignIn('token-2');

    expect(screen.getByText('test-user')).toBeTruthy();
    expect(portals.at(-1)).not.toBe(first);
  });

  it('a portalUrl change gives a Portal loaded from the new portal', async () => {
    arcgis.hasStoredSession('token-1');
    const { rerender } = render(app());
    await arcgis.settle();
    const first = portals.at(-1);

    rerender(app({ portalUrl: 'https://gis.example.org/portal' }));
    await arcgis.settle();
    await arcgis.completeSignIn('token-2');

    expect(screen.getByText('test-user')).toBeTruthy();
    expect(portals.at(-1)).not.toBe(first);
    expect(portals.at(-1)?.url).toBe('https://gis.example.org/portal');
  });

  it.each([
    ['without a policy', undefined],
    ['with a policy', async () => true],
  ])(
    "after a portalUrl change %s, children never see the new portal's token with the old Portal",
    async (_, authorize) => {
      const seen = new Set<string>();
      function Pair() {
        seen.add(`${useArcgisTokenValue()} ${useArcgisPortal().url}`);
        return null;
      }
      arcgis.hasStoredSession('token-1');
      const { rerender } = render(app({ authorize, children: <Pair /> }));
      await arcgis.settle();

      rerender(app({ authorize, children: <Pair />, portalUrl: 'https://gis.example.org/portal' }));
      await arcgis.settle();
      arcgis.holdPortalRequests();
      await arcgis.completeSignIn('token-2');
      await arcgis.refreshTokenTo('token-3'); // while the new Portal loads
      expect([...seen]).toEqual(['token-1 https://www.arcgis.com']);

      await arcgis.answerPortalRequest(); // the Portal's load

      expect([...seen]).toEqual(['token-1 https://www.arcgis.com', 'token-3 https://gis.example.org/portal']);
    },
  );

  it('throws in the fallback, saying to use it in children', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => render(app({ fallback: () => <Profile /> }))).toThrow(/useArcgisPortal\(\).*`children`.*`fallback`/);
  });

  it('throws outside the provider, saying to use it inside', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => render(<Profile />)).toThrow('useArcgisPortal() must be used inside <ArcGISIdentityProvider>.');
  });
});
