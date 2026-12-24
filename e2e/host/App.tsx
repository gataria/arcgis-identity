// A minimal host app for the real-portal check: the package from src/ with the
// real SDK. It shows the status, the signed-in username and whether there is a
// token, never the token itself, so a failure screenshot can't leak one.
import type { ReactNode } from 'react';
import {
  ArcGISIdentityProvider,
  type ArcGISIdentityProviderProps,
  useArcgisIdentity,
  useArcgisPortal,
  useArcgisTokenValue,
} from '../../src/index.js';

export interface HostSettings {
  appId: string;
  portalUrl: string;
  signInPrompt?: ArcGISIdentityProviderProps['signInPrompt'];
}

function Status({ status }: { status: string }) {
  return <p data-testid="status">{status}</p>;
}

function SignedIn() {
  const { status, persistencePromptPending, persist, signOut } = useArcgisIdentity();
  const token = useArcgisTokenValue();
  const portal = useArcgisPortal();
  return (
    <main>
      <Status status={status} />
      <p data-testid="has-token">{token ? 'yes' : 'no'}</p>
      <p data-testid="portal-user">{portal.user?.username ?? 'none'}</p>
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

// What a host app offers on `signInRequired` (#16): `signIn()` sends the
// browser to the portal's sign-in page.
function SignInButton() {
  const { signIn } = useArcgisIdentity();
  return (
    <button type="button" onClick={signIn}>
      Sign in
    </button>
  );
}

/** `children` replaces the signed-in page, e.g. with a /logout route's sign-out. */
export function App({
  appId,
  portalUrl,
  signInPrompt,
  children = <SignedIn />,
}: HostSettings & { children?: ReactNode }) {
  return (
    <ArcGISIdentityProvider
      appId={appId}
      portalUrl={portalUrl}
      signInPrompt={signInPrompt}
      fallback={({ status, error }) => (
        <main>
          <Status status={status} />
          {error && <p data-testid="error">{error.message}</p>}
          {status === 'error' && <TryAgain />}
          {status === 'signInRequired' && <SignInButton />}
        </main>
      )}
    >
      {children}
    </ArcGISIdentityProvider>
  );
}
