import type esriConfig from '@arcgis/core/config.js';
import type IdentityManager from '@arcgis/core/identity/IdentityManager.js';
import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';

/**
 * The ArcGIS SDK modules the package uses. ADR-0003: the SDK needs browser APIs
 * and crashes if evaluated on a server, so it is never imported at module top
 * level, only loaded from effects and actions that run in the browser.
 */
export interface ArcGISSdk {
  identityManager: typeof IdentityManager;
  OAuthInfo: typeof OAuthInfo;
  esriConfig: typeof esriConfig;
}

let loading: Promise<ArcGISSdk> | null = null;
let loaded: ArcGISSdk | null = null;

export function loadSdk(): Promise<ArcGISSdk> {
  loading ??= Promise.all([
    import('@arcgis/core/identity/IdentityManager.js'),
    import('@arcgis/core/identity/OAuthInfo.js'),
    import('@arcgis/core/config.js'),
  ]).then(([identityManager, oAuthInfo, config]) => {
    loaded = {
      identityManager: identityManager.default,
      OAuthInfo: oAuthInfo.default,
      esriConfig: config.default,
    };
    return loaded;
  });
  return loading;
}

/** The SDK if it has already loaded, for actions that must stay synchronous. */
export function loadedSdk(): ArcGISSdk | null {
  return loaded;
}
