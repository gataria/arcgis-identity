import type { ReactNode } from 'react';

/**
 * Where the session is.
 * - `connecting`: acquiring a credential; no token yet.
 * - `authorizing`: authenticated, running the host's `authorize` policy.
 * - `authenticated`: authentication (and authorization, if any) passed; `children` render.
 * - `unauthorized`: the host's `authorize` policy resolved `false`.
 * - `signedOut`: the credential was destroyed or lost its token.
 * - `error`: credential acquisition or `authorize` threw.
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
  /** Rendered instead of `children` whenever the session is not `authenticated`. */
  fallback?: (state: ArcGISIdentityFallbackState) => ReactNode;
  children: ReactNode;
}
