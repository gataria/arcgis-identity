import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { arcgis, sessionRecord } from '../test/arcgis-fake/index.js';
import {
  ArcGISIdentityProvider,
  type ArcGISIdentityProviderProps,
  type ArcGISIdentitySession,
  useArcgisIdentity,
} from './index.js';

const KEY = 'esriJSAPIOAuth';
const PORTAL = 'https://www.arcgis.com';
const stored = (storage: Storage) => JSON.parse(storage.getItem(KEY) ?? '{}');
const slot = (storage: Storage, namespace = '/') => stored(storage)[namespace]?.[PORTAL];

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
    const session = slot(sessionStorage);
    expect(session).toEqual(expect.objectContaining({ refreshToken: 'refresh-token' }));

    act(() => probe.session.persist());

    expect(probe.session.persistencePromptPending).toBe(false);
    expect(slot(localStorage)).toEqual(session);
    expect(slot(sessionStorage)).toBeUndefined();
  });

  it('dismissPersistencePrompt() clears the prompt and keeps the session tab-only', async () => {
    const probe = renderSession();
    await arcgis.settle();
    await arcgis.completeSignIn('token-1');

    act(() => probe.session.dismissPersistencePrompt());

    expect(probe.session.persistencePromptPending).toBe(false);
    expect(slot(sessionStorage)).toBeDefined();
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
    const expired = sessionRecord('app-123', { refreshToken: 'old-refresh-token', expires: Date.now() - 1000 });
    localStorage.setItem(KEY, JSON.stringify({ '/': { [PORTAL]: expired } }));
    const probe = renderSession();
    await arcgis.settle();

    await arcgis.completeSignIn('token-1');
    expect(probe.session.persistencePromptPending).toBe(true);
    const fresh = slot(sessionStorage);

    act(() => probe.session.persist());

    expect(slot(localStorage)).toEqual(fresh);
  });

  it('owes no choice when the user ticked the portal\'s own "Keep me signed in" (#8)', async () => {
    const probe = renderSession();
    await arcgis.settle();

    // The SDK saves the real record to localStorage and leaves an empty one
    // (all null) in sessionStorage.
    await arcgis.completeSignIn('token-1', { keepSignedIn: true });
    const persisted = slot(localStorage);

    expect(probe.session.status).toBe('authenticated');
    expect(probe.session.persistencePromptPending).toBe(false);

    // Even if the host calls persist() anyway, the real session survives.
    act(() => probe.session.persist());
    expect(slot(localStorage)).toEqual(persisted);
  });

  it("persists into the app's authNamespace without disturbing other apps on the origin", async () => {
    const otherApp = { '/': { [PORTAL]: sessionRecord('other-app', { userId: 'someone' }) } };
    localStorage.setItem(KEY, JSON.stringify(otherApp));
    const probe = renderSession({ oauthOptions: { authNamespace: '/app-123' } });
    await arcgis.settle();
    await arcgis.completeSignIn('token-1');
    expect(probe.session.persistencePromptPending).toBe(true);

    const session = slot(sessionStorage, '/app-123');

    act(() => probe.session.persist());

    expect(stored(localStorage)).toEqual({ ...otherApp, '/app-123': { [PORTAL]: session } });
  });

  it('signOut() also drops the persisted session', async () => {
    const probe = renderSession();
    await arcgis.settle();
    await arcgis.completeSignIn('token-1');
    act(() => probe.session.persist());

    act(() => probe.session.signOut());

    expect(probe.session.status).toBe('signedOut');
    expect(probe.session.persistencePromptPending).toBe(false);
    expect(slot(localStorage)).toBeUndefined();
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
