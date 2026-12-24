import type esriConfig from '@arcgis/core/config.js';
import type IdentityManager from '@arcgis/core/identity/IdentityManager.js';
import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import type Portal from '@arcgis/core/portal/Portal.js';

/**
 * The ArcGIS SDK modules the package uses. ADR-0003: the SDK needs browser APIs
 * and crashes if evaluated on a server, so it is never imported at module top
 * level, only loaded from effects and actions that run in the browser.
 */
export interface ArcGISSdk {
  identityManager: typeof IdentityManager;
  OAuthInfo: typeof OAuthInfo;
  esriConfig: typeof esriConfig;
  Portal: typeof Portal;
}

let loading: Promise<ArcGISSdk> | null = null;
let loaded: ArcGISSdk | null = null;

/**
 * Loads the SDK once: concurrent calls share the import in flight. A failed
 * import (e.g. a chunk that didn't download) is not kept, so the next call,
 * such as `refresh()` from `error`, imports again (#13).
 */
export function loadSdk(): Promise<ArcGISSdk> {
  if (loading) return loading;
  const attempt = Promise.all([
    import('@arcgis/core/identity/IdentityManager.js'),
    import('@arcgis/core/identity/OAuthInfo.js'),
    import('@arcgis/core/config.js'),
    import('@arcgis/core/portal/Portal.js'),
  ]).then(([identityManager, oAuthInfo, config, portal]) => {
    loaded = {
      identityManager: identityManager.default,
      OAuthInfo: oAuthInfo.default,
      esriConfig: config.default,
      Portal: portal.default,
    };
    return loaded;
  });
  // Callers still see the rejection: this only forgets the attempt.
  attempt.catch(() => {
    if (loading === attempt) loading = null;
  });
  loading = attempt;
  return attempt;
}

/** The SDK if it has already loaded, for actions that must stay synchronous. */
export function loadedSdk(): ArcGISSdk | null {
  return loaded;
}
