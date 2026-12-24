import type { OAuthInfoProperties } from '@arcgis/core/identity/OAuthInfo.js';
import type { ReactNode } from 'react';

/**
 * Where the session is.
 * - `connecting`: acquiring a credential, then loading the `Portal` that
 *   `useArcgisPortal()` returns.
 * - `authorizing`: authenticated, running the host's `authorize` policy.
 * - `authenticated`: authentication (and authorization, if any) passed; `children` render.
 * - `unauthorized`: the host's `authorize` policy resolved `false`.
 * - `signedOut`: the credential was destroyed or lost its token.
 * - `signInRequired`: only with `signInPrompt="onRequest"`. No session is
 *   stored, and the provider waits for `signIn()` before it opens the portal's
 *   sign-in page.
 * - `error`: credential acquisition, loading the `Portal` or `authorize`
 *   failed, or the SDK failed to load (e.g. on a bad network). Offer
 *   `refresh()` (e.g. a "Try again" button): it loads the SDK again if it
 *   failed, and signs in again. If the `Portal` failed to load, or `authorize`
 *   failed (it threw, or its promise rejected), the user had already signed
 *   in, so `signOut()` works here as usual. Otherwise `signOut()` throws while
 *   the SDK hasn't loaded or a stored session isn't restored, so offer
 *   `refresh()` first (see `signOut()`).
 */
export type ArcGISIdentityStatus =
  | 'connecting'
  | 'authorizing'
  | 'authenticated'
  | 'unauthorized'
  | 'signedOut'
  | 'signInRequired'
  | 'error';

export interface ArcGISIdentityFallbackState {
  status: ArcGISIdentityStatus;
  error?: Error;
}

export interface ArcGISIdentityProviderProps {
  /** The registered OAuth application (client) id. */
  appId: string;
  /** The ArcGIS Online or Enterprise portal. Defaults to `https://www.arcgis.com`. */
  portalUrl?: string;
  /**
   * Further `OAuthInfo` options (e.g. `popup`, `expiration`, `flowType`), forwarded
   * as-is. Read when the provider signs in; later changes take effect on remount.
   */
  oauthOptions?: Omit<OAuthInfoProperties, 'appId' | 'portalUrl'>;
  /**
   * The host's authorization policy (e.g. portal-group membership), run once each
   * time the user authenticates, not on token refreshes. `children` render only
   * if it resolves `true`; `false` gives `unauthorized`, throwing gives `error`.
   * A changed policy runs from the next authentication: it does not re-check
   * the current session. To apply it at once, remount the provider with a new `key`.
   */
  authorize?: (token: string) => Promise<boolean>;
  /**
   * When the portal's sign-in page opens, if no session is stored:
   * - `immediate` (the default): as soon as the provider mounts.
   * - `onRequest`: only once the host calls `signIn()`. Until then the provider
   *   renders `fallback` in `signInRequired`, so the host can show its own page
   *   with a "Sign in" button.
   *
   * Either way, a stored session signs in without a click. So does the page the
   * portal sends the browser back to after sign-in. `onRequest` also suits a
   * `/logout` route (see `signOut()`). Read when the provider signs in: a change
   * takes effect at its next sign-in.
   */
  signInPrompt?: 'immediate' | 'onRequest';
  /** Rendered instead of `children` whenever the session is not `authenticated`. */
  fallback?: (state: ArcGISIdentityFallbackState) => ReactNode;
  children: ReactNode;
}
