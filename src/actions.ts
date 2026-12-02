import IdentityManager from '@arcgis/core/identity/IdentityManager.js';

export const DEFAULT_PORTAL_URL = 'https://www.arcgis.com';

/**
 * The credential is requested against the portal's `/sharing` endpoint.
 * Requesting it against the bare portal URL appears to work (sign-in succeeds
 * and a token is issued) but feature servers federated with the portal then
 * reject that token. It fails quietly, so always go through this function.
 */
export function sharingUrlOf(portalUrl: string): string {
  return `${portalUrl.replace(/\/+$/, '')}/sharing`;
}

// The IdentityManager is a page-wide singleton and there is one provider per
// app, so the mounted provider's portal is the default for standalone actions.
let defaultResourceUrl = sharingUrlOf(DEFAULT_PORTAL_URL);

export function setDefaultResourceUrl(url: string): void {
  defaultResourceUrl = url;
}

/**
 * Signs the user out of every portal by destroying all IdentityManager
 * credentials (OAuth tokens are revoked). A mounted provider observes the
 * credential's `destroy` and moves to `signedOut`.
 */
export function signOut(): void {
  IdentityManager.destroyCredentials();
}

/**
 * Refreshes the token for `resourceUrl` (default: the provider's portal) and
 * resolves to the new token, or `null` if no credential covers that resource.
 * A mounted provider picks up the new token through `token-change`.
 */
export async function refreshToken(resourceUrl: string = defaultResourceUrl): Promise<string | null> {
  const credential = IdentityManager.findCredential(resourceUrl);
  if (!credential) return null;
  await credential.refreshToken();
  return credential.token || null;
}
