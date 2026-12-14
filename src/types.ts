import type { OAuthInfoProperties } from '@arcgis/core/identity/OAuthInfo.js';
import type { ReactNode } from 'react';

/**
 * Where the session is.
 * - `connecting`: acquiring a credential; no token yet.
 * - `authorizing`: authenticated, running the host's `authorize` policy.
 * - `authenticated`: authentication (and authorization, if any) passed; `children` render.
 * - `unauthorized`: the host's `authorize` policy resolved `false`.
 * - `signedOut`: the credential was destroyed or lost its token.
 * - `error`: credential acquisition or `authorize` threw, or the SDK failed to
 *   load (e.g. on a bad network). If the SDK still fails to load, a sign-out
 *   from here can be lost, and the user stays signed in. Offer `refresh()`
 *   (e.g. a "Try again" button): it loads the SDK again, and if a sign-out
 *   was waiting, completes it (see `signOut()`).
 */
export type ArcGISIdentityStatus =
  | 'connecting'
  | 'authorizing'
  | 'authenticated'
  | 'unauthorized'
  | 'signedOut'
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
  /** Rendered instead of `children` whenever the session is not `authenticated`. */
  fallback?: (state: ArcGISIdentityFallbackState) => ReactNode;
  children: ReactNode;
}
