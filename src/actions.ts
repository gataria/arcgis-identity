import IdentityManager from '@arcgis/core/identity/IdentityManager.js';
import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import { forgetPersistedSession } from './persistence.js';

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
// app, so the mounted provider's portal is what the standalone actions act on.
let active: { sharingUrl: string; oAuthInfo?: OAuthInfo } = {
  sharingUrl: sharingUrlOf(DEFAULT_PORTAL_URL),
};

export function setActivePortal(sharingUrl: string, oAuthInfo: OAuthInfo): void {
  active = { sharingUrl, oAuthInfo };
}

/**
 * Signs the user out of every portal by destroying all IdentityManager
 * credentials (OAuth tokens are revoked) and dropping any persisted session.
 * A mounted provider observes the credential's `destroy` and moves to `signedOut`.
 */
export function signOut(): void {
  const { oAuthInfo } = active;
  IdentityManager.destroyCredentials();
  if (oAuthInfo) forgetPersistedSession(oAuthInfo);
}

/**
 * Refreshes the token for `resourceUrl` (default: the provider's portal) and
 * resolves to the new token, or `null` if no credential covers that resource.
 * A mounted provider picks up the new token through `token-change`.
 */
export async function refreshToken(resourceUrl: string = active.sharingUrl): Promise<string | null> {
  const credential = IdentityManager.findCredential(resourceUrl);
  if (!credential) return null;
  await credential.refreshToken();
  return credential.token || null;
}
