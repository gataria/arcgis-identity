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
 *
 * The key is the SDK's own, hard-coded in its OAuthCredential.js, not public API.
 * Re-check it when bumping @arcgis/core: if the SDK renames it, persistence
 * stops working without any error.
 */
export const STORAGE_KEY = 'esriJSAPIOAuth';

type SessionRecords = Record<string, Record<string, unknown> | undefined>;

/**
 * The shared entry, or `{}` if it is missing, isn't valid JSON, or isn't an
 * object. It never throws, so an entry corrupted by another app on the origin
 * or by hand can't break sign-in.
 *
 * When debugging: a corrupt entry looks exactly like "no session stored". The
 * persistence prompt is not owed, and if localStorage's entry is the corrupt
 * one, `persistSession` rewrites it from `{}`, dropping its contents (including
 * any other app's records in it). Inspect the raw `esriJSAPIOAuth`
 * value in devtools before trusting what these functions report.
 */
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
 * Whether a stored record holds a session the SDK would consider valid, by its
 * own rule (OAuthCredential.isValid): a user, a refresh or access token, and
 * either no expiry (with a refresh token) or more than the app's
 * `OAuthInfo.minTimeUntilExpiration` minutes left (30 by default). A record
 * can exist without holding one: the SDK leaves expired records behind, and
 * an all-`null` one in sessionStorage after a sign-in that saved the real
 * record to localStorage.
 *
 * This mirrors an SDK internal, not public API. Re-check it against
 * OAuthCredential.isValid when bumping @arcgis/core. The unit tests would not
 * catch a change, since the SDK fake copies today's rule; the real-portal
 * check (e2e/) would.
 */
export function holdsSession(record: unknown, info: OAuthInfo): boolean {
  if (!record || typeof record !== 'object') return false;
  const { userId, refreshToken, token, expires } = record as Record<string, unknown>;
  if (!userId || !(refreshToken || token)) return false;
  if (expires === null || expires === undefined) return Boolean(refreshToken);
  if (typeof expires !== 'number') return false;
  const now = Date.now();
  return expires > now && expires - now > info.minTimeUntilExpiration * 60 * 1000;
}

/**
 * Whether this app's live session is tab-only: sessionStorage holds it and
 * localStorage does not. Every sign-in lands in sessionStorage unless the user
 * ticked the portal's own "Keep me signed in", which SSO sign-ins (Microsoft,
 * Google, ...) don't offer. Judge by whether records hold a session, not
 * whether they exist: the SDK leaves expired and empty records behind.
 */
export function isTabOnly(info: OAuthInfo): boolean {
  const slot = slotOf(info);
  return (
    holdsSession(slot.get(readRecords(sessionStorage)), info) &&
    !holdsSession(slot.get(readRecords(localStorage)), info)
  );
}

/**
 * Whether localStorage or sessionStorage holds a session for this app that the
 * SDK would restore (see holdsSession).
 */
export function isSessionStored(info: OAuthInfo): boolean {
  const slot = slotOf(info);
  return [localStorage, sessionStorage].some((storage) => holdsSession(slot.get(readRecords(storage)), info));
}

/** Moves this app's session record from sessionStorage to localStorage. */
export function persistSession(info: OAuthInfo): void {
  const slot = slotOf(info);
  const tabRecords = readRecords(sessionStorage);
  const record = slot.get(tabRecords);
  // Never move a record that holds no session: it could overwrite a real one.
  if (!holdsSession(record, info)) return;

  // Write the copy before deleting the original: if anything fails in between,
  // the record is left in both storages rather than in neither.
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
