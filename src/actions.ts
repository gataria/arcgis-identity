import type Credential from '@arcgis/core/identity/Credential.js';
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
 *
 * Once the provider has loaded the SDK, which it must before `children`
 * render, `signOut()` runs at once and cannot be lost. A sign-out button in
 * the signed-in app is always safe to trigger.
 *
 * If `signOut()` is called before the SDK has ever loaded in the page, it must
 * load the SDK first. That can happen before the provider mounts (e.g. on a
 * `/logout` route), while the provider is `connecting`, or in `error` if the
 * SDK fails to load. If that load fails, or `signOut()` runs before the
 * provider has mounted, the sign-out cannot end the stored session yet and is
 * "owed". The provider finishes an owed sign-out the next time it attempts to
 * sign in: when it mounts, or when `refresh()` is called from `error`.
 *
 * Until then, the owed sign-out is kept only in this page and the session
 * stays in storage. A full page load before then loses the sign-out, and the
 * user stays signed in. So a `/logout` route should call `signOut()`, mount
 * the provider, and leave only once `fallback` shows `signedOut`; by then the
 * stored session is gone, and a full page load is safe. If no session was
 * stored (e.g. the user had already signed out), the provider goes on to sign
 * in as usual and sends the user to the portal's sign-in page instead. If
 * `fallback` shows `error`, the SDK failed to load: offer `refresh()`, as
 * below, which loads the SDK again and finishes the sign-out.
 *
 * Signing out cleanly needs the SDK (`destroyCredentials` revokes the tokens),
 * so if the SDK cannot be loaded, the sign-out can fail and the user stays
 * signed in (#22). On the error screen, offer refresh() (e.g. a "Try again" button):
 * it loads the SDK again, and if a sign-out was waiting, completes it.
 */
export function signOut(): void {
  const destroy = ({ identityManager }: ArcGISSdk) => {
    // Read when destroy runs, not when signOut() is called: if the SDK is still
    // loading, the provider registers its OAuthInfo before this runs (#10).
    const { oAuthInfo } = activePortal;
    identityManager.destroyCredentials();
    if (oAuthInfo) {
      forgetPersistedSession(oAuthInfo);
    } else {
      // #30: no provider has registered its OAuthInfo yet (e.g. on a /logout
      // route), so nothing has restored the stored session and destroyCredentials()
      // had nothing to end. The provider's next sign-in ends it.
      signOutOwed = true;
    }
  };
  signOutOwed = false;
  // Synchronous once a provider has loaded the SDK, so the gate shuts at once.
  const sdk = loadedSdk();
  if (sdk) destroy(sdk);
  else {
    loadSdk().then(destroy, () => {
      // #22: since #13 a later load imports the SDK again, and would restore
      // the stored session this call asked to end. The next sign-in ends it.
      signOutOwed = true;
    });
  }
}

// Set when signOut() could not end the stored session: its SDK import failed
// (#22), or no provider had registered its portal yet (#30). Cleared by the
// next signOut().
let signOutOwed = false;

/**
 * Ends a stored session that an earlier signOut() asked to end but could not
 * (its SDK import failed, #22, or no provider had registered its portal, #30),
 * for sign-in to call once the SDK has loaded and `oAuthInfo` is registered. Returns `null` at once if no sign-out is owed: sign-in must then
 * not await, or a signOut() queued behind the same import lands before sign-in
 * restores the session, not after (#10). Otherwise resolves to the restored,
 * now destroyed, credential (its token is gone), or to `null` if no session was
 * stored, and sign-in goes on as usual. Only a stored session is ended: a
 * sign-in the user completes afterwards is not.
 */
export function endOwedSignOut({ identityManager }: ArcGISSdk, sharingUrl: string): Promise<Credential | null> | null {
  if (!signOutOwed) return null;
  signOutOwed = false;
  // checkSignInStatus never starts sign-in: it rejects if no session is stored.
  // It can also reject after restoring one: it then checks the token with the
  // portal, and an HTTP 400 there rejects without destroying the credential
  // (checkAppAccess in @arcgis/core identity/IdentityManagerBase.js). So ask
  // whether a credential was restored, whatever the outcome.
  const settled = () => {
    const restored = identityManager.findCredential(sharingUrl) ?? null;
    // Not re-checked whether the caller still owns the session: the user asked
    // to sign out of the page, so it ends even if that sign-in was cleaned up.
    if (restored) signOut();
    return restored;
  };
  return identityManager.checkSignInStatus(sharingUrl).then(settled, settled);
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
