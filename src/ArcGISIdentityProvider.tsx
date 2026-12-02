import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_PORTAL_URL, refreshToken, setActivePortal, sharingUrlOf, signOut } from './actions.js';
import { type ArcGISIdentitySession, SessionContext, TokenContext } from './context.js';
import { isPersisted, persistSession } from './persistence.js';
import { loadSdk } from './sdk.js';
import { createTokenStore } from './tokenStore.js';
import type { ArcGISIdentityFallbackState, ArcGISIdentityProviderProps } from './types.js';

// The IdentityManager is a page-wide singleton: two providers would fight over it.
let mountedProviders = 0;

function useSingleProviderWarning() {
  useEffect(() => {
    mountedProviders += 1;
    if (mountedProviders > 1) {
      console.warn(
        'Mount only one <ArcGISIdentityProvider> per app: the ArcGIS IdentityManager is a page-wide ' +
          'singleton, so a second provider shares (and can sign out) the first one\'s session.',
      );
    }
    return () => {
      mountedProviders -= 1;
    };
  }, []);
}

function toError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}

export function ArcGISIdentityProvider({
  appId,
  portalUrl = DEFAULT_PORTAL_URL,
  oauthOptions,
  authorize,
  fallback,
  children,
}: ArcGISIdentityProviderProps) {
  if (typeof window === 'undefined') {
    // ADR-0003: the ArcGIS IdentityManager needs browser APIs, so this cannot server-render.
    throw new Error(
      '<ArcGISIdentityProvider> must be client-rendered: the ArcGIS IdentityManager needs `window`. ' +
        "Render it only in the browser (in Next.js: `dynamic(() => import(...), { ssr: false })`).",
    );
  }
  useSingleProviderWarning();
  const [{ status, error }, setSession] = useState<ArcGISIdentityFallbackState>({ status: 'connecting' });
  // Token changes go to this store, never to React state: a refresh re-renders nothing.
  const [tokenStore] = useState(createTokenStore);
  const sharingUrl = sharingUrlOf(portalUrl);
  // Read at sign-in only, so an inline options object doesn't restart sign-in every render.
  const oauthOptionsRef = useRef(oauthOptions);
  oauthOptionsRef.current = oauthOptions;
  const authorizeRef = useRef(authorize);
  authorizeRef.current = authorize;
  const oAuthInfoRef = useRef<OAuthInfo | null>(null);
  // Session Persistence is headless: we say when the choice is owed, the host asks.
  const [persistencePromptPending, setPersistencePromptPending] = useState(false);

  useEffect(() => {
    // Whether this sign-in still owns the session status. Cleared on unmount and
    // when the session ends, so late results (e.g. a slow `authorize`) are ignored.
    let live = true;
    const handles: { remove(): void }[] = [];
    const endSession = () => {
      if (!live) return;
      live = false;
      tokenStore.set(null);
      setPersistencePromptPending(false);
      setSession({ status: 'signedOut' });
    };

    // ADR-0002: the gate is ours, the policy is the host's. It runs once per
    // authentication; token refreshes only update the token store.
    const authorizeSession = async (token: string) => {
      const policy = authorizeRef.current;
      if (policy) {
        setSession({ status: 'authorizing' });
        const allowed = await policy(token);
        if (!live) return;
        if (!allowed) {
          setSession({ status: 'unauthorized' });
          return;
        }
      }
      setSession({ status: 'authenticated' });
      // Owed only if the session isn't already persisted (e.g. by the portal's
      // own "Keep me signed in" box).
      const oAuthInfo = oAuthInfoRef.current;
      setPersistencePromptPending(oAuthInfo !== null && !isPersisted(oAuthInfo));
    };

    const signIn = async () => {
      const { identityManager, OAuthInfo } = await loadSdk();
      if (!live) return;
      const oAuthInfo = new OAuthInfo({ ...oauthOptionsRef.current, appId, portalUrl });
      oAuthInfoRef.current = oAuthInfo;
      setActivePortal({ sharingUrl, oAuthInfo });
      identityManager.registerOAuthInfos([oAuthInfo]);
      return identityManager
        .checkSignInStatus(sharingUrl)
        .catch(() => identityManager.getCredential(sharingUrl));
    };

    signIn()
      .then((credential) => {
        if (!credential || !live) return;
        handles.push(
          // `token-change` carries no payload: read the token off the credential.
          credential.on('token-change', () => {
            if (credential.token) tokenStore.set(credential.token);
            else endSession();
          }),
          credential.on('destroy', endSession),
        );
        tokenStore.set(credential.token);
        return authorizeSession(credential.token);
      })
      .catch((cause: unknown) => {
        if (live) setSession({ status: 'error', error: toError(cause) });
      });

    return () => {
      live = false;
      for (const handle of handles) handle.remove();
    };
  }, [appId, portalUrl, sharingUrl, tokenStore]);

  const session = useMemo<ArcGISIdentitySession>(
    () => ({
      status,
      error,
      signOut,
      refresh: (resourceUrl = sharingUrl) => refreshToken(resourceUrl),
      persistencePromptPending,
      persist: () => {
        if (oAuthInfoRef.current) persistSession(oAuthInfoRef.current);
        setPersistencePromptPending(false);
      },
      dismissPersistencePrompt: () => setPersistencePromptPending(false),
    }),
    [status, error, sharingUrl, persistencePromptPending],
  );

  return (
    <TokenContext.Provider value={tokenStore}>
      <SessionContext.Provider value={session}>
        {status === 'authenticated' ? children : fallback?.(error ? { status, error } : { status })}
      </SessionContext.Provider>
    </TokenContext.Provider>
  );
}
