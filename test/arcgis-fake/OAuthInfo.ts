/** Fake of `@arcgis/core/identity/OAuthInfo.js`: records the options it was built with. */
export default class OAuthInfo {
  appId?: string;
  portalUrl = 'https://www.arcgis.com';
  authNamespace = '/';
  flowType = 'auto';
  popup = false;
  [option: string]: unknown;

  constructor(properties: Record<string, unknown> = {}) {
    Object.assign(this, properties);
  }
}
