/// <reference types="node" />
// The Next host app: renders the tree in ../../host/App.tsx with its portal
// settings. Next writes NEXT_PUBLIC_* variables into the browser bundle at
// build time; nextHost() in e2e/playwright.config.ts sets them.
import { App, type HostSettings } from '../../host/App.js';
import { hostHooks } from '../../host/inspect.js';

const settings: HostSettings = {
  appId: process.env.NEXT_PUBLIC_ARCGIS_APP_ID as string,
  portalUrl: process.env.NEXT_PUBLIC_ARCGIS_PORTAL_URL as string,
};

window.__host = hostHooks(settings.portalUrl);

export default function Host() {
  return <App {...settings} />;
}
