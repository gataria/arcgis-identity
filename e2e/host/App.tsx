// A minimal host app for the real-portal check: the package from src/ with the
// real SDK. It shows the status and whether there is a token, never the token
// itself, so a failure screenshot can't leak one.
import { ArcGISIdentityProvider, useArcgisIdentity, useArcgisTokenValue } from '../../src/index.js';

export interface HostSettings {
  appId: string;
  portalUrl: string;
}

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

export function App({ appId, portalUrl }: HostSettings) {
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
