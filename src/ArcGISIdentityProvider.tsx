import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_PORTAL_URL,
  endOwedSignOut,
  refreshToken,
  restoreSession,
  setActivePortal,
  sharingUrlOf,
  signOut,
} from './actions.js';
import { type ArcGISIdentitySession, SessionContext, TokenContext } from './context.js';
import { isTabOnly, persistSession } from './persistence.js';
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
          "singleton, so a second provider shares (and can sign out) the first one's session.",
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

/**
 * Signs the user in to an ArcGIS portal, runs the host's `authorize` policy,
 * and renders `children` only once both pass (`fallback` until then). Mount
 * one per app: the ArcGIS IdentityManager is page-wide.
 *
 * Props are expected to stay stable. If they change after mount:
 * - `appId` or `portalUrl`: sign-in restarts with the new value, then
 *   `authorize` runs again. The IdentityManager hands back any credential it
 *   already holds for the portal, so an `appId` change on the same portal
 *   keeps the current credential and token. The status stays where it was
 *   until `authorize` starts (`authorizing`), so without a policy `children`
 *   stay mounted throughout.
 * - `oauthOptions` and `authorize`: kept for the next sign-in; the current
 *   session is not re-checked.
 *
 * To apply a change at once, give the provider a new React `key`: it remounts,
 * signing in and running `authorize` again. `children` unmount and `fallback`
 * shows `connecting` (then `authorizing`, with a policy) meanwhile; a stored
 * session is reused, so the user is not normally sent back through the
 * portal's sign-in page.
 *
 * @example
 * <ArcGISIdentityProvider key={policyVersion} appId="..." authorize={policy} fallback={Fallback}>
 *   <App />
 * </ArcGISIdentityProvider>
 */
export function ArcGISIdentityProvider({
  appId,
  portalUrl = DEFAULT_PORTAL_URL,
  oauthOptions,
  authorize,
  signInPrompt = 'immediate',
  fallback,
  children,
}: ArcGISIdentityProviderProps) {
  if (typeof window === 'undefined') {
    // ADR-0003: the ArcGIS IdentityManager needs browser APIs, so this cannot server-render.
    throw new Error(
      '<ArcGISIdentityProvider> must be client-rendered: the ArcGIS IdentityManager needs `window`. ' +
        'Render it only in the browser (in Next.js: `dynamic(() => import(...), { ssr: false })`).',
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
  const signInPromptRef = useRef(signInPrompt);
  signInPromptRef.current = signInPrompt;
  const oAuthInfoRef = useRef<OAuthInfo | null>(null);
  // Session Persistence is headless: we say when the choice is owed, the host asks.
  const [persistencePromptPending, setPersistencePromptPending] = useState(false);
  // The current sign-in attempt. `refresh()` and `signIn()` replace it with a
  // new object, which re-runs the sign-in effect below: that is how they sign in
  // again. Every attempt first reuses a stored session, or finishes a redirect
  // sign-in the portal has just sent the browser back from. If neither applies:
  // - `prompt: true` (only `signIn()` sets it): the attempt opens the portal's
  //   sign-in page.
  // - `prompt: false` (on mount, and from `refresh()`): with `signInPrompt`
  //   `onRequest`, the attempt lands in `signInRequired` instead. With
  //   `immediate`, it opens the page anyway.
  // A change to `appId` or `portalUrl` re-runs the effect with the same attempt.
  // So after `signIn()`, it may open the portal's page again without another
  // click. Not reset on purpose: the user asked to sign in (#16).
  const [signInAttempt, setSignInAttempt] = useState({ prompt: false });

  useEffect(() => {
    // Whether this sign-in still owns the session status. Cleared on unmount and
    // when the session ends, so late results (e.g. a slow `authorize`) are ignored.
    let live = true;
    const handles: { remove(): void }[] = [];
    const endSession = () => {
      if (!live) return;
      live = false;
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
      // Owed while the session is tab-only (see isTabOnly).
      const oAuthInfo = oAuthInfoRef.current;
      setPersistencePromptPending(oAuthInfo !== null && isTabOnly(oAuthInfo));
    };

    const signInToPortal = async () => {
      const sdk = await loadSdk();
      const { identityManager, OAuthInfo, esriConfig } = sdk;
      if (!live) return;
      // Portal items (e.g. web maps in <arcgis-map>) load from esriConfig's portal.
      esriConfig.portalUrl = portalUrl;
      const oAuthInfo = new OAuthInfo({
        // The authorization-code flow yields a refresh token: it is what a
        // persisted session keeps, so it can outlive the tab.
        flowType: 'authorization-code',
        ...oauthOptionsRef.current,
        appId,
        portalUrl,
      });
      oAuthInfoRef.current = oAuthInfo;
      setActivePortal({ sharingUrl, oAuthInfo });
      identityManager.registerOAuthInfos([oAuthInfo]);
      // #22, #30: if an earlier signOut() couldn't end the stored session (its SDK
      // import failed, or it ran before any provider registered its portal), the
      // sign-out is "owed", and the session it asked to end is still in storage,
      // where getCredential below would restore it and sign the user back in. Now that the SDK has loaded and this portal is registered,
      // carry out that sign-out first.
      //
      // `null` means no sign-out is owed, the usual case. Don't await it then: even
      // awaiting `null` pauses sign-in for a tick, and a signOut() waiting on the
      // same SDK import would run in that pause, before getCredential restores the
      // session it's meant to end (#10).
      const owedSignOut = endOwedSignOut(sdk, sharingUrl);
      if (owedSignOut) {
        // A credential here was restored and destroyed: the `.then` below sees
        // its token is gone.
        // `null`: no session was stored, so sign in as usual.
        const ended = await owedSignOut;
        if (ended || !live) return ended;
      }
      // Reuses a stored session if there is one. Else, with `prompt`, starts
      // interactive sign-in; without it, resolves to `null` (see `signInAttempt`).
      const prompt = signInAttempt.prompt || signInPromptRef.current === 'immediate';
      const credential = await restoreSession(sdk, sharingUrl, prompt);
      if (!credential) {
        // `null`: `signInPrompt` is `onRequest`, no session is stored, and no
        // sign-in was asked for.
        if (live) setSession({ status: 'signInRequired' });
        return null;
      }
      // #36: a signOut() while restoring has ended it: the `.then` below sees
      // the token is gone.
      if (!credential.token) return credential;
      // A stored session's token may have expired: refresh it before the gate
      // sees it. If that fails, carry on; the SDK keeps refreshing on its own.
      await credential.refreshToken()?.catch(() => {});
      return credential;
    };

    signInToPortal()
      .then((credential) => {
        if (!credential || !live) return;
        handles.push(
          // `token-change` carries no payload: read the token off the credential.
          credential.on('token-change', () => {
            if (!live) return;
            if (credential.token) tokenStore.set(credential.token);
            else endSession();
          }),
          credential.on('destroy', endSession),
        );
        // #10: the credential may have been destroyed (e.g. by signOut()) before
        // the listeners above were attached, so nothing observed it. A
        // credential without a token is a session that has already ended.
        if (!credential.token) {
          endSession();
          return;
        }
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
  }, [appId, portalUrl, sharingUrl, tokenStore, signInAttempt]);

  // Clear the token only once `children` have unmounted: React runs their
  // effect cleanups before this effect, so every synchronous read inside
  // `children` (render, effects, cleanups, handlers) still sees a token.
  useEffect(() => {
    if (status === 'signedOut') tokenStore.set(null);
  }, [status, tokenStore]);

  const session = useMemo<ArcGISIdentitySession>(
    () => ({
      status,
      error,
      signOut,
      refresh: (resourceUrl = sharingUrl) => {
        if (status === 'signedOut' || status === 'signInRequired' || status === 'error' || status === 'unauthorized') {
          // No live session to refresh: re-establish identity instead. Sign-in
          // restarts and the gate runs again; the session reports the outcome.
          setSession({ status: 'connecting' });
          setSignInAttempt({ prompt: false });
          return Promise.resolve(null);
        }
        return refreshToken(resourceUrl);
      },
      signIn: () => {
        if (status !== 'signInRequired' && status !== 'signedOut' && status !== 'error') return;
        setSession({ status: 'connecting' });
        setSignInAttempt({ prompt: true });
      },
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
