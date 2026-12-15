/// <reference types="vite/client" />
// A minimal host app for the real-portal check: the package from src/ with the
// real SDK. It shows the status and whether there is a token, never the token
// itself, so a failure screenshot can't leak one.
import { createRoot } from 'react-dom/client';
import { ArcGISIdentityProvider, useArcgisIdentity, useArcgisTokenValue } from '../../src/index.js';

const appId: string = import.meta.env.VITE_ARCGIS_APP_ID;
const portalUrl: string = import.meta.env.VITE_ARCGIS_PORTAL_URL;

function Status({ status }: { status: string }) {
  return <p data-testid="status">{status}</p>;
}

function SignedIn() {
  const { status } = useArcgisIdentity();
  const token = useArcgisTokenValue();
  return (
    <main>
      <Status status={status} />
      <p data-testid="has-token">{token ? 'yes' : 'no'}</p>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('No #root element');
createRoot(root).render(
  <ArcGISIdentityProvider
    appId={appId}
    portalUrl={portalUrl}
    fallback={({ status, error }) => (
      <main>
        <Status status={status} />
        {error && <p data-testid="error">{error.message}</p>}
      </main>
    )}
  >
    <SignedIn />
  </ArcGISIdentityProvider>,
);
