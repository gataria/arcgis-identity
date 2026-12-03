import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { type ArcGISIdentitySession, ArcGISIdentityProvider, type ArcGISIdentityProviderProps, useArcgisIdentity } from './index.js';

const KEY = 'esriJSAPIOAuth';
const stored = (storage: Storage) => JSON.parse(storage.getItem(KEY) ?? '{}');

function renderSession(props: Partial<ArcGISIdentityProviderProps> = {}) {
  const probe: { session?: ArcGISIdentitySession } = {};
  function Probe() {
    probe.session = useArcgisIdentity();
    return null;
  }
  render(
    <ArcGISIdentityProvider appId="app-123" fallback={() => <Probe />} {...props}>
      <Probe />
    </ArcGISIdentityProvider>,
  );
  return {
    get session() {
      if (!probe.session) throw new Error('Probe has not rendered');
      return probe.session;
    },
  };
}

describe('session persistence', () => {
  it('asks for a choice after sign-in and persist() moves the session to localStorage', async () => {
    const probe = renderSession();
    await arcgis.settle();
    expect(probe.session.persistencePromptPending).toBe(false);

    await arcgis.completeSignIn('token-1');
    expect(probe.session.persistencePromptPending).toBe(true);
    expect(stored(sessionStorage)['/']['https://www.arcgis.com']).toBeDefined();

    act(() => probe.session.persist());

    expect(probe.session.persistencePromptPending).toBe(false);
    expect(stored(localStorage)['/']['https://www.arcgis.com']).toEqual({ appId: 'app-123', userId: 'test-user' });
    expect(stored(sessionStorage)['/']?.['https://www.arcgis.com']).toBeUndefined();
  });

  it('dismissPersistencePrompt() clears the prompt and keeps the session tab-only', async () => {
    const probe = renderSession();
    await arcgis.settle();
    await arcgis.completeSignIn('token-1');

    act(() => probe.session.dismissPersistencePrompt());

    expect(probe.session.persistencePromptPending).toBe(false);
    expect(stored(sessionStorage)['/']['https://www.arcgis.com']).toBeDefined();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('owes no choice when the session is already persisted', async () => {
    arcgis.hasStoredSession('token-1', { persisted: true });
    const probe = renderSession();
    await arcgis.settle();

    expect(probe.session.status).toBe('authenticated');
    expect(probe.session.persistencePromptPending).toBe(false);
  });

  it('asks again when a fresh tab-only sign-in sits beside an expired persisted session', async () => {
    // e.g. an SSO user persisted weeks ago; that session expired, and the SDK
    // saved their new sign-in to sessionStorage, leaving the old record behind.
    const expired = { '/': { 'https://www.arcgis.com': { appId: 'app-123', userId: 'old-session' } } };
    localStorage.setItem(KEY, JSON.stringify(expired));
    const probe = renderSession();
    await arcgis.settle();

    await arcgis.completeSignIn('token-1');
    expect(probe.session.persistencePromptPending).toBe(true);

    act(() => probe.session.persist());

    expect(stored(localStorage)['/']['https://www.arcgis.com']).toEqual({ appId: 'app-123', userId: 'test-user' });
  });

  it('owes no choice when the user ticked the portal\'s own "Keep me signed in"', async () => {
    const probe = renderSession();
    await arcgis.settle();

    await arcgis.completeSignIn('token-1', { keepSignedIn: true });

    expect(probe.session.status).toBe('authenticated');
    expect(probe.session.persistencePromptPending).toBe(false);
  });

  it("persists into the app's authNamespace without disturbing other apps on the origin", async () => {
    const otherApp = { '/': { 'https://www.arcgis.com': { appId: 'other-app', userId: 'someone' } } };
    localStorage.setItem(KEY, JSON.stringify(otherApp));
    const probe = renderSession({ oauthOptions: { authNamespace: '/app-123' } });
    await arcgis.settle();
    await arcgis.completeSignIn('token-1');
    expect(probe.session.persistencePromptPending).toBe(true);

    act(() => probe.session.persist());

    expect(stored(localStorage)).toEqual({
      ...otherApp,
      '/app-123': { 'https://www.arcgis.com': { appId: 'app-123', userId: 'test-user' } },
    });
  });

  it('signOut() also drops the persisted session', async () => {
    const probe = renderSession();
    await arcgis.settle();
    await arcgis.completeSignIn('token-1');
    act(() => probe.session.persist());

    act(() => probe.session.signOut());

    expect(probe.session.status).toBe('signedOut');
    expect(probe.session.persistencePromptPending).toBe(false);
    expect(stored(localStorage)['/']['https://www.arcgis.com']).toBeUndefined();
  });

  it('renders no prompt UI of its own', async () => {
    const { container } = render(
      <ArcGISIdentityProvider appId="app-123">
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();
    await arcgis.completeSignIn('token-1');

    expect(container.innerHTML).toBe('<p>protected</p>');
  });
});
