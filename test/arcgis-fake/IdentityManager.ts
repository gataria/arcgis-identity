/**
 * Fake of the `@arcgis/core/identity/IdentityManager.js` singleton, aliased in
 * for every test by `vitest.config.ts`. Tests drive it through `arcgis` (see
 * `./index.ts`) to play the part of the portal and the user.
 *
 * It models only the observable SDK behaviour the module relies on:
 * - `checkSignInStatus` resolves only when a session is already stored.
 * - `getCredential` starts sign-in; with the redirect flow the page navigates
 *   away, so the promise simply stays pending until the test signs the user in.
 * - A `Credential` emits `token-change` (no payload: read `credential.token`)
 *   and `destroy`; `destroyCredentials()` destroys every credential.
 */
import type OAuthInfo from './OAuthInfo.js';

type Listener = () => void;

export class FakeCredential {
  private listeners = new Map<string, Set<Listener>>();
  nextRefreshToken: string | null = null;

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

class FakeIdentityManager {
  oAuthInfos: OAuthInfo[] = [];
  credentials: FakeCredential[] = [];
  storedToken: string | null = null;
  requestedUrls: string[] = [];
  pending: Pending[] = [];

  reset() {
    this.oAuthInfos = [];
    this.credentials = [];
    this.storedToken = null;
    this.requestedUrls = [];
    this.pending = [];
  }

  registerOAuthInfos(infos: OAuthInfo[]) {
    this.oAuthInfos.push(...infos);
  }

  checkSignInStatus(url: string): Promise<FakeCredential> {
    this.requestedUrls.push(url);
    if (this.storedToken === null) {
      return Promise.reject(new Error('identity-manager:not-signed-in'));
    }
    return Promise.resolve(this.addCredential(this.storedToken, url));
  }

  getCredential(url: string): Promise<FakeCredential> {
    this.requestedUrls.push(url);
    return new Promise((resolve, reject) => this.pending.push({ url, resolve, reject }));
  }

  findCredential(url: string | null | undefined): FakeCredential | undefined {
    if (!url) return undefined;
    return this.credentials.find((c) => url.startsWith(c.server));
  }

  destroyCredentials() {
    const all = this.credentials;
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
