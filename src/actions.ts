import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import { forgetPersistedSession } from './persistence.js';
import { type ArcGISSdk, loadedSdk, loadSdk } from './sdk.js';

export const DEFAULT_PORTAL_URL = 'https://www.arcgis.com';

/**
 * The credential is requested against the portal's `/sharing` endpoint.
 * Requesting it against the bare portal URL appears to work (sign-in succeeds
 * and a token is issued) but ArcGIS servers federated with the portal then
 * reject that token. It fails quietly, so always go through this function.
 */
export function sharingUrlOf(portalUrl: string): string {
  return `${portalUrl.replace(/\/+$/, '')}/sharing`;
}

/** The portal the mounted provider signs in to, and the OAuthInfo it registered. */
export interface ActivePortal {
  sharingUrl: string;
  oAuthInfo?: OAuthInfo;
}

// The IdentityManager is a page-wide singleton and there is one provider per
// app, so the mounted provider's portal is what the standalone actions act on.
let activePortal: ActivePortal = { sharingUrl: sharingUrlOf(DEFAULT_PORTAL_URL) };

export function setActivePortal(portal: ActivePortal): void {
  activePortal = portal;
}

/**
 * Signs the user out of every portal by destroying all IdentityManager
 * credentials (OAuth tokens are revoked) and dropping any persisted session.
 * A mounted provider observes the credential's `destroy` and moves to `signedOut`.
 */
export function signOut(): void {
  const destroy = ({ identityManager }: ArcGISSdk) => {
    // Read when destroy runs, not when signOut() is called: if the SDK is still
    // loading, the provider registers its OAuthInfo before this runs (#10).
    const { oAuthInfo } = activePortal;
    identityManager.destroyCredentials();
    if (oAuthInfo) forgetPersistedSession(oAuthInfo);
  };
  // Synchronous once a provider has loaded the SDK, so the gate shuts at once.
  const sdk = loadedSdk();
  if (sdk) destroy(sdk);
  else void loadSdk().then(destroy);
}

/**
 * Refreshes the token for `resourceUrl` (default: the provider's portal) and
 * resolves to it. If no credential covers the resource yet (e.g. a server
 * federated with the portal), one is obtained first; if the user is not signed
 * in at all, that starts sign-in. A mounted provider picks up a new portal
 * token through `token-change`.
 */
export async function refreshToken(resourceUrl: string = activePortal.sharingUrl): Promise<string | null> {
  const { identityManager } = await loadSdk();
  const credential = await identityManager.getCredential(resourceUrl);
  await credential.refreshToken();
  return credential.token || null;
}
