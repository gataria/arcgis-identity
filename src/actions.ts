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
 * It ends only a session the SDK holds as a credential, as the SDK's own
 * `destroyCredentials()` does (ADR-0005). From the provider's `children`, such
 * as a sign-out button, it always works. Elsewhere:
 * - while the `Portal` loads (the end of `connecting`), in `authorizing` and
 *   `unauthorized`, and in `error` after the `Portal` failed to load or
 *   `authorize` failed, it works too: the SDK holds the credential;
 * - in `signedOut` and `signInRequired`, it does nothing: no session is stored;
 * - it doesn't cancel an Interactive Sign-in in progress (e.g. in a popup):
 *   with nothing stored yet, it does nothing, and the sign-in goes on;
 * - it throws, and leaves any stored session as it is, until the SDK can end
 *   it. That's before a provider has loaded the SDK (e.g. at a page's top
 *   level, before the provider mounts), and while a stored session isn't
 *   restored yet (earlier in `connecting`, or `error` after sign-in failed).
 *   On `error`, offer `refresh()` instead.
 *
 * A `/logout` route mounts the provider with `signInPrompt="onRequest"` and no
 * `authorize`, and its `children` call `signOut()` once they mount. The
 * README's "A `/logout` route" has the details.
 *
 * @throws If the SDK can't end the session yet (see above).
 */
export function signOut(): void {
  const sdk = loadedSdk();
  const { sharingUrl, oAuthInfo } = activePortal;
  if (!sdk || !oAuthInfo) throw new Error(SIGN_OUT_BEFORE_SDK);
  const { identityManager } = sdk;
  if (!identityManager.findCredential(sharingUrl) && isSessionStored(oAuthInfo)) {
    throw new Error(SIGN_OUT_BEFORE_RESTORE);
  }
  identityManager.destroyCredentials();
  forgetPersistedSession(oAuthInfo);
}

// What signOut() throws. Exported for the tests and the real-portal check.
export const SIGN_OUT_BEFORE_SDK =
  "signOut() can't end the session before <ArcGISIdentityProvider> has loaded the ArcGIS SDK, so the user is " +
  "still signed in. Call it from the provider's `children`, such as a sign-out button or a /logout route's (see " +
  'the README).';
export const SIGN_OUT_BEFORE_RESTORE =
  "signOut() can't end the session before <ArcGISIdentityProvider> has restored the stored session, so the user " +
  "is still signed in. Call it from the provider's `children`, such as a sign-out button or a /logout route's " +
  '(see the README).';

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
 * still reads and exchanges. A signOut() meanwhile finds no credential, so it
 * throws rather than leave a session it can't end (#36, #38).
 */
export async function restoreSession(
  { identityManager }: ArcGISSdk,
  sharingUrl: string,
  prompt = true,
): Promise<Credential | null> {
  if (prompt) return identityManager.getCredential(sharingUrl);
  return identityManager.checkSignInStatus(sharingUrl).catch((cause: unknown) => {
    if ((cause as { name?: unknown } | null)?.name === 'identity-manager:not-authenticated') return null;
    throw cause;
  });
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
