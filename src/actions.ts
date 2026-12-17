import type Credential from '@arcgis/core/identity/Credential.js';
import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import { forgetPersistedSession, isSessionStored } from './persistence.js';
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
 * Signs the user out of this app, on every portal, by destroying all
 * IdentityManager credentials (which asks the portal to revoke the OAuth
 * tokens) and dropping any persisted session.
 * A mounted provider observes the credential's `destroy` and moves to `signedOut`.
 *
 * Nothing beyond this app: it doesn't ask the portal or an SSO identity
 * provider to end their own sign-in sessions. In #34, after a sign-out, the
 * next sign-in showed the portal's sign-in form, on ArcGIS Online and ArcGIS
 * Enterprise. With an SSO account (tried on Enterprise only), choosing the
 * identity provider there then signed the user straight in, without a
 * password. That's common with SSO: one sign-in at the identity provider
 * usually covers every app that uses it.
 *
 * Once `children` have rendered, `signOut()` runs at once and cannot be lost.
 * A sign-out button in the signed-in app is always safe to trigger.
 *
 * Before then, the SDK may not have restored the stored session yet, so
 * `signOut()` cannot end it at once. The sign-out is then "owed", and the
 * provider finishes it as soon as it can:
 * - while the provider is `connecting`: once the SDK has restored the
 *   session, before `children` render;
 * - before the provider mounts (e.g. on a `/logout` route): when it mounts;
 * - if the SDK fails to load: when `refresh()` is called from `error`, or the
 *   next time the provider mounts;
 * - if sign-in fails while a session is still stored (`error`): when
 *   `refresh()` is called, or the next time the provider mounts.
 *
 * Until then, the owed sign-out is kept only in this page and the session
 * stays in storage. A full page load before then loses the sign-out, and the
 * user stays signed in. So a `/logout` route should call `signOut()`, mount
 * the provider, and leave only once `fallback` shows `signedOut`; by then the
 * stored session is gone, and a full page load is safe.
 *
 * If no session was stored (e.g. the user had already signed out), the
 * provider goes on to sign in as usual and sends the user to the portal's
 * sign-in page instead. With an SSO Account, choosing the Identity Provider
 * there can sign the user straight back in (see above). To show the route's
 * own page instead, give the provider `signInPrompt="onRequest"`, and leave
 * once `fallback` shows `signedOut` or `signInRequired`. If `fallback` shows
 * `error`, the SDK failed to load: offer `refresh()`, as below, which loads
 * the SDK again and finishes the sign-out.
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
    const { sharingUrl, oAuthInfo } = activePortal;
    // #36: a session is stored, but the provider's getCredential has not
    // restored it yet, so destroyCredentials() below has nothing to end. Leave
    // the record in storage: the SDK revokes its refresh token only when it
    // destroys a credential restored from it. restoreSession ends it once
    // restored. Checked before destroyCredentials(), which removes any
    // restored credential and its record.
    const unrestored =
      oAuthInfo !== undefined && !identityManager.findCredential(sharingUrl) && isSessionStored(oAuthInfo);
    identityManager.destroyCredentials();
    if (oAuthInfo && !unrestored) {
      forgetPersistedSession(oAuthInfo);
    } else {
      // #30: or no provider has registered its OAuthInfo yet (e.g. on a /logout
      // route), so nothing has restored the stored session either. The
      // provider's next sign-in ends it.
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
// (#22), no provider had registered its portal yet (#30), or the provider's
// getCredential had not restored it yet (#36). Cleared by the next signOut().
let signOutOwed = false;

/**
 * The provider's sign-in for its portal. With `prompt` (the default), it calls
 * getCredential: reuses a stored session, else starts interactive sign-in.
 * Without it, it calls checkSignInStatus, which also reuses a stored session
 * and finishes a redirect sign-in the portal has just sent the browser back
 * from (`_doSignIn` in @arcgis/core identity/IdentityManagerBase.js), but
 * resolves to `null` rather than starting sign-in.
 *
 * Before getCredential holds a credential, it asks the portal for its server
 * info, reads the stored session, and exchanges its refresh token
 * (`@arcgis/core` identity/IdentityManagerBase.js). checkSignInStatus skips the
 * server-info request, unless the app is on the portal's own origin, but
 * still reads and exchanges. A signOut() meanwhile finds no credential to
 * destroy, so it is owed (#36): this ends it as soon as the credential exists,
 * which revokes its refresh token. The credential it resolves to then holds
 * no token.
 */
export async function restoreSession(
  { identityManager }: ArcGISSdk,
  sharingUrl: string,
  prompt = true,
): Promise<Credential | null> {
  const credential = prompt
    ? await identityManager.getCredential(sharingUrl)
    : await identityManager.checkSignInStatus(sharingUrl).catch((cause: unknown) => {
        if ((cause as { name?: unknown } | null)?.name === 'identity-manager:not-authenticated') return null;
        throw cause;
      });
  // Not re-checked whether the caller still owns the session: the user asked
  // to sign out of the page, so it ends even if that sign-in was cleaned up.
  if (signOutOwed) signOut();
  return credential;
}

/**
 * Ends a stored session that an earlier signOut() asked to end but could not
 * (see `signOutOwed`), for sign-in to call once the SDK has loaded and
 * `oAuthInfo` is registered, before `restoreSession`. Returns `null` at once
 * if no sign-out is owed: sign-in must then not await, or a signOut() queued
 * behind the same import lands before sign-in restores the session, not after
 * (#10). Otherwise resolves to the restored, now destroyed, credential (its
 * token is gone), or to `null` if no session was stored, and sign-in goes on
 * as usual. Only a stored session is ended: a sign-in the user completes
 * afterwards is not.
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
