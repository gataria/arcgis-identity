/**
 * Fake of `@arcgis/core/portal/Portal.js`. It models only what the module
 * relies on:
 * - `load()` (`load` and `fetchSelf` in portal/Portal.js) makes one request to
 *   the portal (`/portals/self`), answered on a later turn or when the test
 *   answers it. If the SDK holds a credential for the portal, it fills in
 *   `user`. Not modelled: with no credential, a real one first tries to restore
 *   a stored session, and fills in `user` if the user signs in later.
 * - Later `load()` calls share the first one's result, a failure included
 *   (core/Loadable.js).
 * - After sign-out, it keeps its `user`, as a real one does (real-portal check,
 *   December 2026). Queries aren't modelled. A real one then goes out without a
 *   token, and if the portal refuses it with an authentication error, the SDK
 *   starts sign-in (request/process.js). In that run, the portal answered
 *   `queryItems` without opening the sign-in page, but `user.fetchItems()` sent
 *   the browser there.
 */
import esriConfig from './config.js';
import identityManager from './IdentityManager.js';

export default class Portal {
  url = esriConfig.portalUrl;
  user: { username: string } | null = null;
  private loading: Promise<this> | null = null;

  constructor(properties: { url?: string } = {}) {
    Object.assign(this, properties);
  }

  load(): Promise<this> {
    this.loading ??= this.fetchSelf();
    return this.loading;
  }

  private async fetchSelf(): Promise<this> {
    const credential = identityManager.findCredential(`${this.url.replace(/\/+$/, '')}/sharing/rest/portals/self`);
    await identityManager.portalRequest();
    const failure = identityManager.portalLoadFailure;
    if (failure) {
      identityManager.portalLoadFailure = null;
      throw failure;
    }
    if (credential) this.user = { username: credential.userId };
    return this;
  }
}
