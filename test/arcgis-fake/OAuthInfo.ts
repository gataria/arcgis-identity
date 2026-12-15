/** Fake of `@arcgis/core/identity/OAuthInfo.js`: records the options it was built with. */
export default class OAuthInfo {
  appId?: string;
  portalUrl = 'https://www.arcgis.com';
  authNamespace = '/';
  flowType = 'auto';
  popup = false;
  // From @arcgis/core identity/OAuthInfo.js: the constructor's default. Minutes a
  // stored session must have left for OAuthCredential.isValid to restore it.
  minTimeUntilExpiration = 30;
  [option: string]: unknown;

  constructor(properties: Record<string, unknown> = {}) {
    Object.assign(this, properties);
  }
}
