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

// React runs a parent's effects after its children's, so by the time this
// calls signOut(), the provider's sign-in has started loading the SDK and is
// `connecting` (#10).
function SignOutWhileConnecting() {
  useEffect(() => {
    signOut();
  }, []);
  return <App {...settings} />;
}

// Paths the sign-out scenarios (#29) load, each calling signOut() at a
// different point as the app loads:
// - `/logout`: before the provider mounts, as a logout route does (#30);
// - `/sign-out-while-connecting`: after the provider has started loading the SDK.
if (window.location.pathname === '/logout') signOut();

const root = document.getElementById('root');
if (!root) throw new Error('No #root element');
createRoot(root).render(
  window.location.pathname === '/sign-out-while-connecting' ? <SignOutWhileConnecting /> : <App {...settings} />,
);
