/// <reference types="vite/client" />
// The Vite host app: renders the tree in App.tsx with its portal settings.
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { signOut } from '../../src/index.js';
import { App, type HostSettings } from './App.js';
import { hostHooks } from './inspect.js';

// `/?signInPrompt=onRequest` (#16) renders the provider with that prop. The
// choice is kept in sessionStorage, so it holds on the page the portal sends
// the browser back to. The query is dropped before the provider loads the SDK:
// the SDK sends the page's URL as the redirect URL, and only the bare origin
// is registered with the OAuth app.
const SIGN_IN_PROMPT_KEY = 'host:signInPrompt';
if (new URLSearchParams(window.location.search).get('signInPrompt') === 'onRequest') {
  sessionStorage.setItem(SIGN_IN_PROMPT_KEY, 'onRequest');
  window.history.replaceState(window.history.state, '', window.location.pathname);
}

const settings: HostSettings = {
  appId: import.meta.env.VITE_ARCGIS_APP_ID,
  portalUrl: import.meta.env.VITE_ARCGIS_PORTAL_URL,
  signInPrompt: sessionStorage.getItem(SIGN_IN_PROMPT_KEY) === 'onRequest' ? 'onRequest' : 'immediate',
};

window.__host = hostHooks(settings.portalUrl);

// `/logout` follows the README's recipe for a `/logout` route (#30, #38): the
// provider with `signInPrompt="onRequest"`, and `children` that call signOut()
// once they mount. `signOutRan` tells the check that signOut() returned
// without throwing.
function SignOutOnMount() {
  useEffect(() => {
    signOut();
    window.__host.signOutRan = true;
  }, []);
  return null;
}

const root = document.getElementById('root');
if (!root) throw new Error('No #root element');
createRoot(root).render(
  window.location.pathname === '/logout' ? (
    <App {...settings} signInPrompt="onRequest">
      <SignOutOnMount />
    </App>
  ) : (
    <App {...settings} />
  ),
);
