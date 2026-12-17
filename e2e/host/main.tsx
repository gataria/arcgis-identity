/// <reference types="vite/client" />
// A minimal host app for the real-portal check: the package from src/ with the
// real SDK. It shows the status and whether there is a token, never the token
// itself, so a failure screenshot can't leak one.
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ArcGISIdentityProvider, signOut, useArcgisIdentity, useArcgisTokenValue } from '../../src/index.js';
import { hostHooks } from './inspect.js';

const appId: string = import.meta.env.VITE_ARCGIS_APP_ID;
const portalUrl: string = import.meta.env.VITE_ARCGIS_PORTAL_URL;

window.__host = hostHooks(portalUrl);

function Status({ status }: { status: string }) {
  return <p data-testid="status">{status}</p>;
}

function SignedIn() {
  // Set while rendering, not in an effect: the check asks whether `children`
  // rendered at all, even for a render React then throws away.
  window.__host.childrenRendered = true;
  const { status, persistencePromptPending, persist, signOut } = useArcgisIdentity();
  const token = useArcgisTokenValue();
  return (
    <main>
      <Status status={status} />
      <p data-testid="has-token">{token ? 'yes' : 'no'}</p>
      <p data-testid="persistence-prompt">{persistencePromptPending ? 'pending' : 'none'}</p>
      <button type="button" onClick={persist}>
        Stay signed in
      </button>
      <button type="button" onClick={signOut}>
        Sign out
      </button>
    </main>
  );
}

// What a host app offers on `error`: `refresh()` signs in again, which imports
// the SDK again if it failed to load (#31).
function TryAgain() {
  const { refresh } = useArcgisIdentity();
  return (
    <button type="button" onClick={() => refresh()}>
      Try again
    </button>
  );
}

function App() {
  return (
    <ArcGISIdentityProvider
      appId={appId}
      portalUrl={portalUrl}
      fallback={({ status, error }) => (
        <main>
          <Status status={status} />
          {error && <p data-testid="error">{error.message}</p>}
          {status === 'error' && <TryAgain />}
        </main>
      )}
    >
      <SignedIn />
    </ArcGISIdentityProvider>
  );
}

// React runs a parent's effects after its children's, so by the time this
// calls signOut(), the provider's sign-in has started loading the SDK and is
// `connecting` (#10).
function SignOutWhileConnecting() {
  useEffect(() => {
    signOut();
  }, []);
  return <App />;
}

// Paths the sign-out scenarios (#29) load, each calling signOut() at a
// different point as the app loads:
// - `/logout`: before the provider mounts, as a logout route does (#30);
// - `/sign-out-while-connecting`: after the provider has started loading the SDK.
if (window.location.pathname === '/logout') signOut();

const root = document.getElementById('root');
if (!root) throw new Error('No #root element');
createRoot(root).render(
  window.location.pathname === '/sign-out-while-connecting' ? <SignOutWhileConnecting /> : <App />,
);
