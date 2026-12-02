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
 *   signs the user in.
 * - A `Credential` emits `token-change` (no payload: read `credential.token`)
 *   and `destroy`; `destroyCredentials()` destroys every credential.
 * - Sign-in saves a record to the `esriJSAPIOAuth` storage entry at
 *   `[authNamespace][portalUrl]`: in sessionStorage, or in localStorage if the
 *   user ticked the portal's "Keep me signed in". Destroying the credential
 *   deletes the record only from the storage it was saved to.
 */
import type OAuthInfo from './OAuthInfo.js';

type Listener = () => void;

export class FakeCredential {
  private listeners = new Map<string, Set<Listener>>();
  nextRefreshToken: string | null = null;
  nextRefreshError: Error | null = null;

  constructor(
    public token: string,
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

  destroy() {
    this.token = '';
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

function readRecords(storage: Storage): Records {
  return JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}') as Records;
}

class FakeIdentityManager {
  oAuthInfos: OAuthInfo[] = [];
  credentials: FakeCredential[] = [];
  storedToken: string | null = null;
  storedIn: Storage | null = null;
  storedTokenRefreshesTo: string | null = null;
  refreshFailure: Error | null = null;
  requestedUrls: string[] = [];
  pending: Pending[] = [];

  reset() {
    this.oAuthInfos = [];
    this.credentials = [];
    this.storedToken = null;
    this.storedIn = null;
    this.storedTokenRefreshesTo = null;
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

  /** Writes the record the SDK saves on sign-in, merged into the shared entry. */
  saveRecord(storage: Storage, userId = 'test-user') {
    const info = this.oAuthInfos.at(-1);
    if (!info) throw new Error('No OAuthInfo registered');
    const namespace = info.authNamespace;
    const records = readRecords(storage);
    records[namespace] = { ...records[namespace], [info.portalUrl]: { appId: info.appId, userId } };
    storage.setItem(STORAGE_KEY, JSON.stringify(records));
    this.storedIn = storage;
  }

  deleteRecord() {
    const info = this.oAuthInfos.at(-1);
    if (!info || !this.storedIn) return;
    const records = readRecords(this.storedIn);
    delete records[info.authNamespace]?.[info.portalUrl];
    this.storedIn.setItem(STORAGE_KEY, JSON.stringify(records));
  }

  getCredential(url: string): Promise<FakeCredential> {
    this.requestedUrls.push(url);
    const existing = this.findCredential(url);
    if (existing) return Promise.resolve(existing);
    const portalCredential = this.credentials[0];
    if (portalCredential) return Promise.resolve(this.addCredential(`${portalCredential.token}+server`, url));
    if (this.storedToken !== null) {
      if (this.storedIn) this.saveRecord(this.storedIn);
      const credential = this.addCredential(this.storedToken, url);
      credential.nextRefreshToken = this.storedTokenRefreshesTo;
      credential.nextRefreshError = this.refreshFailure;
      return Promise.resolve(credential);
    }
    return new Promise((resolve, reject) => this.pending.push({ url, resolve, reject }));
  }

  findCredential(url: string | null | undefined): FakeCredential | undefined {
    if (!url) return undefined;
    return this.credentials.find((c) => url.startsWith(c.server));
  }

  destroyCredentials() {
    const all = this.credentials;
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
