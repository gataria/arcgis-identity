import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';

/**
 * The ArcGIS SDK keeps OAuth sessions in one storage entry under this fixed
 * key, holding `{ [authNamespace]: { [portalUrl]: sessionRecord } }`. Every app
 * on the origin shares that entry; set `oauthOptions.authNamespace` to keep two
 * same-origin apps apart. A fresh sign-in is saved to sessionStorage (it ends
 * with the tab) unless the user ticked the portal's own "Keep me signed in",
 * which saves to localStorage. On load the SDK reads both.
 *
 * Like the SDK, this module only ever touches its own app's slot, merging into
 * whatever else the entry holds.
 */
const STORAGE_KEY = 'esriJSAPIOAuth';

type SessionRecords = Record<string, Record<string, unknown> | undefined>;

function readRecords(storage: Storage): SessionRecords {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as SessionRecords) : {};
  } catch {
    return {};
  }
}

function writeRecords(storage: Storage, records: SessionRecords): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(records));
}

/**
 * This app's slot in the shared entry. Read from the OAuthInfo when used,
 * since the SDK may update it after sign-in (e.g. to the user's org URL).
 */
function slotOf(info: OAuthInfo) {
  const { authNamespace, portalUrl } = info;
  return {
    get: (records: SessionRecords) => records[authNamespace]?.[portalUrl],
    set(records: SessionRecords, record: unknown) {
      records[authNamespace] = { ...records[authNamespace], [portalUrl]: record };
    },
    delete(records: SessionRecords) {
      delete records[authNamespace]?.[portalUrl];
    },
  };
}

/**
 * Whether this app's live session is tab-only, i.e. the SDK saved it to
 * sessionStorage. That is where every sign-in lands unless the user ticked the
 * portal's own "Keep me signed in", which SSO sign-ins (Microsoft, Google, ...)
 * don't offer. Check sessionStorage, not localStorage: when a persisted session
 * expires, the SDK leaves its record in localStorage and saves the next sign-in
 * to sessionStorage, and that new session still needs the choice.
 */
export function isTabOnly(info: OAuthInfo): boolean {
  return slotOf(info).get(readRecords(sessionStorage)) !== undefined;
}

/** Moves this app's session record from sessionStorage to localStorage. */
export function persistSession(info: OAuthInfo): void {
  const slot = slotOf(info);
  const tabRecords = readRecords(sessionStorage);
  const record = slot.get(tabRecords);
  if (record === undefined) return;

  const persistedRecords = readRecords(localStorage);
  slot.set(persistedRecords, record);
  writeRecords(localStorage, persistedRecords);

  slot.delete(tabRecords);
  writeRecords(sessionStorage, tabRecords);
}

/**
 * Removes this app's persisted record. The SDK deletes a record only from the
 * storage it signed in with (sessionStorage), so after `persistSession` its own
 * sign-out would leave a revoked session behind in localStorage.
 */
export function forgetPersistedSession(info: OAuthInfo): void {
  const slot = slotOf(info);
  const persistedRecords = readRecords(localStorage);
  if (slot.get(persistedRecords) === undefined) return;
  slot.delete(persistedRecords);
  writeRecords(localStorage, persistedRecords);
}
