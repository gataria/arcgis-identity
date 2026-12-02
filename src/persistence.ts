import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';

/**
 * The ArcGIS SDK keeps OAuth sessions in one storage entry under this fixed
 * key, holding `{ [authNamespace]: { [portalUrl]: record } }`. Every app on
 * the origin shares that entry; set `oauthOptions.authNamespace` to keep two
 * same-origin apps apart. A fresh sign-in is saved to sessionStorage (it ends
 * with the tab) unless the user ticked the portal's own "Keep me signed in",
 * which saves to localStorage. On load the SDK reads both.
 */
const STORAGE_KEY = 'esriJSAPIOAuth';

type Records = Record<string, Record<string, unknown> | undefined>;

function read(storage: Storage): Records {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Records) : {};
  } catch {
    return {};
  }
}

// The SDK may update the info (e.g. to the user's org URL), so read it when used.
const slotOf = (info: OAuthInfo) => [info.authNamespace, info.portalUrl] as const;

export function isPersisted(info: OAuthInfo): boolean {
  const [namespace, portalUrl] = slotOf(info);
  return read(localStorage)[namespace]?.[portalUrl] !== undefined;
}

/**
 * Moves this app's session record from sessionStorage to localStorage, merging
 * it into whatever other apps on the origin have stored there.
 */
export function persistSession(info: OAuthInfo): void {
  const [namespace, portalUrl] = slotOf(info);
  const session = read(sessionStorage);
  const record = session[namespace]?.[portalUrl];
  if (record === undefined) return;

  const local = read(localStorage);
  local[namespace] = { ...local[namespace], [portalUrl]: record };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(local));

  delete session[namespace]?.[portalUrl];
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

/**
 * Removes this app's persisted record. The SDK deletes a record only from the
 * storage it signed in with (sessionStorage), so after `persistSession` its own
 * sign-out would leave a revoked session behind in localStorage.
 */
export function forgetPersistedSession(info: OAuthInfo): void {
  const [namespace, portalUrl] = slotOf(info);
  const local = read(localStorage);
  if (local[namespace]?.[portalUrl] === undefined) return;
  delete local[namespace]?.[portalUrl];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
}
