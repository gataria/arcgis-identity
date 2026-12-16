/**
 * Fake of the `@arcgis/core/identity/IdentityManager.js` singleton, aliased in
 * for every test by `vitest.config.ts`. Tests drive it through `arcgis` (see
 * `./index.ts`) to play the part of the portal and the user.
 *
 * It models only the observable SDK behaviour the module relies on:
 * - `getCredential` returns the credential already covering the URL; else,
 *   once signed in to the portal, silently issues one for a federated server;
 *   else reuses a stored session; else starts sign-in, and with the redirect
 *   flow the page navigates away, so the promise stays pending until the test
 *   signs the user in. `checkSignInStatus` does the same but never starts
 *   sign-in: with no session to hand back it rejects.
 * - A `Credential` emits `token-change` (no payload: read `credential.token`)
 *   and `destroy`; `destroyCredentials()` destroys every credential; when no
 *   credentials are present (e.g. before a stored session is restored), it
 *   does nothing, and the stored session stays in localStorage or
 *   sessionStorage, wherever the SDK saved it.
 *   Destroying a credential sets its `token` to `null` (not `''`, though the
 *   SDK types it `string`) and emits `token-change` before `destroy`.
 * - Sign-in saves a record to the `esriJSAPIOAuth` storage entry at
 *   `[authNamespace][portalUrl]`, in the SDK's order: an in-progress record
 *   (all `null` once the PKCE values are spent) goes to sessionStorage; the
 *   real record then goes to sessionStorage, or to localStorage if the user
 *   ticked the portal's "Keep me signed in", which leaves the empty
 *   sessionStorage record behind. Destroying the credential deletes the
 *   record only from the storage it was saved to.
 * - A stored session is restored only if its record passes the SDK's
 *   `OAuthCredential.isValid`, which needs more than
 *   `OAuthInfo.minTimeUntilExpiration` minutes left (30 by default, as in the
 *   SDK). If it fails, the SDK neither restores nor deletes it: sign-in starts
 *   as if nothing were stored (`checkSignInStatus` rejects), and the expired or
 *   about-to-expire record stays in localStorage or sessionStorage, left
 *   behind once the user signs in again.
 *
 * Beside the SDK, `arcgis.failNextImport` models the browser or bundler: a
 * dynamic import of the SDK that fails once (a chunk that didn't download),
 * then succeeds. Its comment says where that holds and where it is unverified.
 */
import type OAuthInfo from './OAuthInfo.js';

type Listener = () => void;

export class FakeCredential {
  private listeners = new Map<string, Set<Listener>>();
  nextRefreshToken: string | null = null;
  nextRefreshError: Error | null = null;

  constructor(
    public token: string | null,
    public server: string,
    public userId = 'test-user',
  ) {}

  on(type: string, listener: Listener) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
    return { remove: () => set.delete(listener) };
  }

  emit(type: string) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }

  /** Mirrors the SDK: assigning a new token fires `token-change`. */
  setToken(token: string) {
    this.token = token;
    this.emit('token-change');
  }

  refreshToken() {
    const error = this.nextRefreshError;
    if (error) {
      this.nextRefreshError = null;
      return Promise.reject(error);
    }
    if (this.nextRefreshToken !== null) this.setToken(this.nextRefreshToken);
    return Promise.resolve();
  }

  // From @arcgis/core identity/Credential.js, Credential.destroy(): it nulls the
  // token (despite the `token: string` typing), then emits `token-change`, then
  // `destroy`.
  destroy() {
    this.token = null;
    this.emit('token-change');
    this.emit('destroy');
  }
}

interface Pending {
  url: string;
  resolve: (credential: FakeCredential) => void;
  reject: (error: unknown) => void;
}

const STORAGE_KEY = 'esriJSAPIOAuth';

type Records = Record<string, Record<string, unknown>>;

// A stored session's `expires` is when its refresh token expires. Two weeks is
// the portal's default maximum refresh-token lifetime (an administrator can
// change it): https://doc.esri.com/en/arcgis-enterprise/latest/administer/specify-the-default-token-expiration-time.html
// Tests only need a record that is still valid; one testing expiry should set
// `expires` itself rather than rely on this value.
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;

/** The shape the SDK's OAuthCredential saves. */
export interface SessionRecord {
  appId: string | null;
  codeVerifier: string | null;
  expires: number | null;
  refreshToken: string | null;
  ssl: boolean | null;
  stateUID: string | null;
  token: string | null;
  userId: string | null;
}

/** A signed-in session (authorization-code flow): a refresh token, no access token. */
export function sessionRecord(appId: string, overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    appId,
    codeVerifier: null,
    expires: Date.now() + TWO_WEEKS_MS,
    refreshToken: 'refresh-token',
    ssl: true,
    stateUID: null,
    token: null,
    userId: 'test-user',
    ...overrides,
  };
}

/** What the SDK leaves once an in-progress sign-in's PKCE values are spent. */
export function spentSignInRecord(appId: string): SessionRecord {
  return { ...sessionRecord(appId), expires: null, refreshToken: null, ssl: null, userId: null };
}

// From @arcgis/core identity/OAuthCredential.js, isValid(): whether the SDK
// restores a stored record. getCredential and checkSignInStatus skip a record
// that fails it but don't delete it (IdentityManagerBase.js): the expired or
// about-to-expire record stays in localStorage or sessionStorage.
function isValid(record: SessionRecord, info: OAuthInfo): boolean {
  if (!record.userId || !(record.refreshToken || record.token)) return false;
  if (record.expires === null) return Boolean(record.refreshToken);
  const now = Date.now();
  return record.expires > now && (record.expires - now) / 1000 > info.minTimeUntilExpiration * 60;
}

function readRecords(storage: Storage): Records {
  return JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}') as Records;
}

class FakeIdentityManager {
  oAuthInfos: OAuthInfo[] = [];
  credentials: FakeCredential[] = [];
  storedToken: string | null = null;
  storedIn: Storage | null = null;
  storedTokenRefreshesTo: string | null = null;
  /** The stored record's `expires`; `undefined` for the fake's default. */
  storedExpires: number | null | undefined = undefined;
  refreshFailure: Error | null = null;
  requestedUrls: string[] = [];
  pending: Pending[] = [];

  reset() {
    this.oAuthInfos = [];
    this.credentials = [];
    this.storedToken = null;
    this.storedIn = null;
    this.storedTokenRefreshesTo = null;
    this.storedExpires = undefined;
    this.refreshFailure = null;
    this.requestedUrls = [];
    this.pending = [];
  }

  /** Like the SDK, a new info replaces any registered for the same portal. */
  registerOAuthInfos(infos: OAuthInfo[]) {
    for (const info of infos) {
      this.oAuthInfos = this.oAuthInfos.filter((i) => i.portalUrl !== info.portalUrl);
      this.oAuthInfos.push(info);
    }
  }

  /** Writes a record to this app's slot, merged into the shared entry. */
  private writeRecord(storage: Storage, record: SessionRecord) {
    const info = this.oAuthInfos.at(-1);
    if (!info) throw new Error('No OAuthInfo registered');
    const records = readRecords(storage);
    records[info.authNamespace] = { ...records[info.authNamespace], [info.portalUrl]: record };
    storage.setItem(STORAGE_KEY, JSON.stringify(records));
  }

  private get appId() {
    return String(this.oAuthInfos.at(-1)?.appId);
  }

  /** The record a sign-in saves, saved to the given storage (localStorage or sessionStorage). */
  saveRecord(storage: Storage) {
    this.writeRecord(storage, sessionRecord(this.appId));
    this.storedIn = storage;
  }

  /** The SDK's saves during an interactive (redirect) sign-in. */
  saveSignInRecords(keepSignedIn: boolean) {
    this.writeRecord(sessionStorage, spentSignInRecord(this.appId));
    this.saveRecord(keepSignedIn ? localStorage : sessionStorage);
  }

  deleteRecord() {
    const info = this.oAuthInfos.at(-1);
    if (!info || !this.storedIn) return;
    const records = readRecords(this.storedIn);
    delete records[info.authNamespace]?.[info.portalUrl];
    this.storedIn.setItem(STORAGE_KEY, JSON.stringify(records));
  }

  /**
   * Writes the stored session's record, as an earlier visit would have left it.
   * The fake writes it only once an OAuthInfo is registered, since that gives
   * the record's slot. `null` if no session is stored.
   */
  private writeStoredRecord(): SessionRecord | null {
    if (this.storedToken === null || !this.storedIn || !this.oAuthInfos.length) return null;
    const record = sessionRecord(this.appId, this.storedExpires === undefined ? {} : { expires: this.storedExpires });
    this.writeRecord(this.storedIn, record);
    return record;
  }

  getCredential(url: string): Promise<FakeCredential> {
    this.requestedUrls.push(url);
    const existing = this.findCredential(url);
    if (existing) return Promise.resolve(existing);
    const portalCredential = this.credentials[0];
    if (portalCredential) return Promise.resolve(this.addCredential(`${portalCredential.token}+server`, url));
    const storedToken = this.storedToken;
    const stored = this.writeStoredRecord();
    const info = this.oAuthInfos.at(-1);
    if (storedToken !== null && stored && info && isValid(stored, info)) {
      const credential = this.addCredential(storedToken, url);
      credential.nextRefreshToken = this.storedTokenRefreshesTo;
      credential.nextRefreshError = this.refreshFailure;
      return Promise.resolve(credential);
    }
    return new Promise((resolve, reject) => this.pending.push({ url, resolve, reject }));
  }

  // From @arcgis/core identity/IdentityManagerBase.js: checkSignInStatus is
  // checkAppAccess, which is getCredential with `prompt: false`, so it never
  // starts sign-in and rejects if there is no session to hand back. Not
  // modelled: checkAppAccess then validates the token with the portal.
  checkSignInStatus(url: string): Promise<FakeCredential> {
    if (this.findCredential(url) || this.credentials[0]) return this.getCredential(url);
    const stored = this.writeStoredRecord();
    const info = this.oAuthInfos.at(-1);
    if (stored && info && isValid(stored, info)) return this.getCredential(url);
    return Promise.reject(new Error('identity-manager:not-authenticated'));
  }

  findCredential(url: string | null | undefined): FakeCredential | undefined {
    if (!url) return undefined;
    return this.credentials.find((c) => url.startsWith(c.server));
  }

  destroyCredentials() {
    const all = this.credentials;
    // From @arcgis/core identity/IdentityManagerBase.js, destroyCredentials(): it
    // destroys each credential it holds, then emits `credentials-destroy`. With
    // none, it deletes nothing: a stored session not yet restored stays in storage.
    if (!all.length) return;
    this.deleteRecord();
    this.credentials = [];
    this.storedToken = null;
    for (const credential of all) credential.destroy();
  }

  addCredential(token: string, url: string) {
    const credential = new FakeCredential(token, url);
    this.credentials.push(credential);
    return credential;
  }
}

const identityManager = new FakeIdentityManager();

export type { FakeIdentityManager };
export default identityManager;
