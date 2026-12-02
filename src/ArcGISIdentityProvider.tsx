import IdentityManager from '@arcgis/core/identity/IdentityManager.js';
import OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_PORTAL_URL, refreshToken, setDefaultResourceUrl, sharingUrlOf, signOut } from './actions.js';
import { type ArcGISIdentitySession, SessionContext, TokenContext } from './context.js';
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

  useEffect(() => {
    let active = true;
    const handles: { remove(): void }[] = [];
    const endSession = () => {
      tokenStore.set(null);
      setSession({ status: 'signedOut' });
    };

    setDefaultResourceUrl(sharingUrl);
    IdentityManager.registerOAuthInfos([new OAuthInfo({ ...oauthOptionsRef.current, appId, portalUrl })]);

    IdentityManager.checkSignInStatus(sharingUrl)
      .catch(() => IdentityManager.getCredential(sharingUrl))
      .then((credential) => {
        if (!active) return;
        handles.push(
          // `token-change` carries no payload: read the token off the credential.
          credential.on('token-change', () => {
            if (credential.token) tokenStore.set(credential.token);
            else endSession();
          }),
          credential.on('destroy', endSession),
        );
        tokenStore.set(credential.token);
        setSession({ status: 'authenticated' });
      })
      .catch((cause: unknown) => {
        if (active) setSession({ status: 'error', error: toError(cause) });
      });

    return () => {
      active = false;
      for (const handle of handles) handle.remove();
    };
  }, [appId, portalUrl, sharingUrl, tokenStore]);

  const session = useMemo<ArcGISIdentitySession>(
    () => ({
      status,
      error,
      signOut,
      refresh: (resourceUrl = sharingUrl) => refreshToken(resourceUrl),
    }),
    [status, error, sharingUrl],
  );

  return (
    <TokenContext.Provider value={tokenStore}>
      <SessionContext.Provider value={session}>
        {status === 'authenticated' ? children : fallback?.(error ? { status, error } : { status })}
      </SessionContext.Provider>
    </TokenContext.Provider>
  );
}
