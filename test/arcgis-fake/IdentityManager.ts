/**
 * Fake of the `@arcgis/core/identity/IdentityManager.js` singleton, aliased in
 * for every test by `vitest.config.ts`. Tests drive it through `arcgis` (see
 * `./index.ts`) to play the part of the portal and the user.
 *
 * It models only the observable SDK behaviour the module relies on:
 * - `getCredential` returns the credential already covering the URL; else,
 *   once signed in to the portal, silently issues one for a federated server
 *   (any URL not on another portal with a registered OAuthInfo);
 *   else reuses a stored session; else starts sign-in, and with the redirect
 *   flow the page navigates away, so the promise stays pending until the test
 *   signs the user in. `checkSignInStatus` does the same but never starts
 *   sign-in: with no session to hand back it rejects, with the SDK's
 *   `identity-manager:not-authenticated` error, which is not an `Error`
 *   (core/Error.js).
 *   Once it has a credential with a token, `checkSignInStatus` asks the
 *   portal about that token before it resolves (one more portal request), so
 *   the credential already exists, and `destroyCredentials()` can destroy it,
 *   while that request is out. The portal always accepts the token: its
 *   rejections are not modelled.
 *   `checkSignInStatus` also finishes a redirect sign-in whose code is in the
 *   URL, on the page the portal sends the browser back to (`_doSignIn`). Not
 *   modelled: tests never leave the page. The real-portal check covers it (#16).
 * - Reusing a stored session takes requests to the portal, each answered on a
 *   later event-loop turn (or when the test answers it, after
 *   `arcgis.holdPortalRequests()`). The first `getCredential` for a portal
 *   asks for its server info before reading storage, so the record is read
 *   as it is once the portal answers, not when `getCredential` was called.
 *   `checkSignInStatus` never prompts, so it skips that request and reads
 *   storage at once. Then the refresh token is exchanged, and only once the portal answers
 *   does the credential exist. Until then, `destroyCredentials()` finds
 *   nothing to destroy.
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
 *   sessionStorage record behind. Destroying the credential revokes the
 *   session's refresh token (`arcgis.revokedRefreshTokens`), then deletes the
 *   record only from the storage it was saved to.
 * - A stored session is restored only if its record passes the SDK's
 *   `OAuthCredential.isValid`, which needs more than
 *   `OAuthInfo.minTimeUntilExpiration` minutes left (30 by default, as in the
 *   SDK). If it fails, the SDK neither restores nor deletes it: sign-in starts
 *   as if nothing were stored (`checkSignInStatus` rejects), and the expired or
 *   about-to-expire record stays in localStorage or sessionStorage, left
 *   behind once the user signs in again.
 *
 * `Portal` is modelled in `./Portal.ts`, whose header lists what it models.
 * `arcgis.holdPortalRequests()` holds its load request too.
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
  /**
   * The refresh token of the stored session behind this credential (the SDK's
   * `_oAuthCred`), or `null` for one without (e.g. a federated server's).
   */
  sessionRefreshToken: string | null = null;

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
  // token (despite the `token: string` typing), destroys its stored session
  // (`_oAuthCred.destroy()`), then emits `token-change`, then `destroy`.
  // OAuthCredential.destroy() (identity/OAuthCredential.js) revokes the
  // session's refresh token (`oauth2/revokeToken`). Not modelled: with no
  // refresh token it revokes the access token instead, and it revokes nothing
  // once the session has expired.
  destroy() {
    this.token = null;
    if (this.sessionRefreshToken) revokedRefreshTokens.push(this.sessionRefreshToken);
    this.emit('token-change');
    this.emit('destroy');
  }
}

/** Refresh tokens revoked with the portal, oldest first. */
export const revokedRefreshTokens: string[] = [];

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

/** The refresh token of every session the fake saves. */
export const SESSION_REFRESH_TOKEN = 'refresh-token';

/** A signed-in session (authorization-code flow): a refresh token, no access token. */
export function sessionRecord(appId: string, overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    appId,
    codeVerifier: null,
    expires: Date.now() + TWO_WEEKS_MS,
    refreshToken: SESSION_REFRESH_TOKEN,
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

// From @arcgis/core core/Error.js: the SDK rejects with this, whose `name` is
// the error's code (e.g. `identity-manager:not-authenticated`, in
// identity/IdentityManagerBase.js). It is a plain class: not an `Error`.
class SdkError {
  readonly type = 'error';
  constructor(
    readonly name: string,
    readonly message: string,
  ) {}

  toString() {
    return `[${this.name}]: ${this.message}`;
  }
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
  /** Whether the stored session's record still has to be written (see writeStoredRecord). */
  storedRecordUnwritten = false;
  /** Portals whose `portals/self` request has been answered. */
  portalsKnown = new Set<string>();
  holdingPortalRequests = false;
  heldPortalRequests: (() => void)[] = [];
  portalLoadFailure: Error | null = null;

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
    this.storedRecordUnwritten = false;
    this.portalsKnown = new Set();
    revokedRefreshTokens.length = 0;
    this.holdingPortalRequests = false;
    this.heldPortalRequests = [];
    this.portalLoadFailure = null;
  }

  /**
   * A request to the portal. Like the network, it is answered on a later
   * event-loop turn, never in the same one; or, while the test holds portal
   * requests, once the test answers it.
   */
  portalRequest(): Promise<void> {
    return new Promise((resolve) => {
      if (this.holdingPortalRequests) this.heldPortalRequests.push(() => resolve());
      else setTimeout(resolve, 0);
    });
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
   * Writes the stored session's record once, as an earlier visit would have
   * left it, so that the module can change it before the SDK reads it. The
   * fake writes it only once an OAuthInfo is registered, since that gives the
   * record's slot.
   */
  private writeStoredRecord() {
    if (!this.storedRecordUnwritten || !this.storedIn || !this.oAuthInfos.length) return;
    this.storedRecordUnwritten = false;
    const record = sessionRecord(this.appId, this.storedExpires === undefined ? {} : { expires: this.storedExpires });
    this.writeRecord(this.storedIn, record);
  }

  /** The stored session's record as it is in storage now, or `undefined`. */
  private readStoredRecord(info: OAuthInfo): SessionRecord | undefined {
    if (!this.storedIn) return undefined;
    return readRecords(this.storedIn)[info.authNamespace]?.[info.portalUrl] as SessionRecord | undefined;
  }

  getCredential(url: string, { prompt = true } = {}): Promise<FakeCredential> {
    this.requestedUrls.push(url);
    const existing = this.findCredential(url);
    if (existing) return Promise.resolve(existing);
    // From @arcgis/core identity/IdentityManagerBase.js: getCredential hands back
    // a credential it holds only for the same server (`_findCredential`). Else
    // `_doSignIn` gets a token from a portal's credential for a server whose
    // `owningSystemUrl` is that portal. Another portal has none, so it goes
    // through sign-in. The fake knows a portal by its registered OAuthInfo. Not
    // modelled: arcgis.com domains that share a sign-in (`_isIdProvider`).
    const portalCredential = this.credentials[0];
    const isAnotherPortal = this.oAuthInfos.some(
      ({ portalUrl }) => url.startsWith(portalUrl) && !portalCredential?.server.startsWith(portalUrl),
    );
    if (portalCredential && !isAnotherPortal)
      return Promise.resolve(this.addCredential(`${portalCredential.token}+server`, url));
    this.writeStoredRecord();
    return this.restoreOrSignIn(url, prompt);
  }

  // From @arcgis/core identity/IdentityManagerBase.js. With no credential for
  // the portal, getCredential first asks the portal for `portals/self`
  // (`_selfReq`, `_getPortalSelf`), but only the first time it may prompt for
  // that portal, and `_doSignIn` waits for the answer. Only then does it read
  // the stored session from storage (`_oAuthCred`, an OAuthCredential). If
  // the record holds a refresh token, it exchanges it for an access token
  // (`_getOAuthToken`), and only once the portal answers does it add the
  // credential to `credentials`. Until then, `destroyCredentials()` finds
  // nothing to destroy.
  private async restoreOrSignIn(url: string, prompt: boolean): Promise<FakeCredential> {
    const portal = new URL(url).origin;
    if (prompt && !this.portalsKnown.has(portal)) {
      await this.portalRequest();
      this.portalsKnown.add(portal);
    }
    const storedToken = this.storedToken;
    const info = this.oAuthInfos.at(-1);
    const stored = info && this.readStoredRecord(info);
    if (storedToken !== null && stored && info && isValid(stored, info)) {
      if (stored.refreshToken) await this.portalRequest();
      const credential = this.addCredential(storedToken, url);
      credential.sessionRefreshToken = stored.refreshToken;
      credential.nextRefreshToken = this.storedTokenRefreshesTo;
      credential.nextRefreshError = this.refreshFailure;
      return credential;
    }
    if (!prompt) throw new SdkError('identity-manager:not-authenticated', 'User is not signed in.');
    return new Promise((resolve, reject) => this.pending.push({ url, resolve, reject }));
  }

  // From @arcgis/core identity/IdentityManagerBase.js: checkSignInStatus is
  // checkAppAccess, which is getCredential with `prompt: false`, so it never
  // starts sign-in and rejects if there is no session to hand back, with the
  // name `identity-manager:not-authenticated` (`_doSignIn`). checkAppAccess
  // then asks the portal about the credential's token (a request to the
  // portal's `/sharing/rest` with it) and resolves only once the portal
  // answers. Not modelled: its answers other than "valid" (HTTP 498 destroys
  // the credential and rejects, HTTP 400 rejects and keeps it).
  async checkSignInStatus(url: string): Promise<FakeCredential> {
    const credential = await this.getCredential(url, { prompt: false });
    if (credential.token) await this.portalRequest();
    return credential;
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
