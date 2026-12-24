import type Portal from '@arcgis/core/portal/Portal.js';
import { type Context, createContext, useContext } from 'react';
import type { TokenStore } from './tokenStore.js';
import type { ArcGISIdentityStatus } from './types.js';

/** The session as `useArcgisIdentity()` exposes it: where it is, and the actions that change it. */
export interface ArcGISIdentitySession {
  /**
   * Where the session is. `children` render only in `authenticated`; in every
   * other status the provider renders the host's `fallback` instead.
   * See {@link ArcGISIdentityStatus} for each value.
   */
  status: ArcGISIdentityStatus;
  /** Why the session is in `error`: what sign-in, loading the `Portal` or `authorize` threw. Unset in every other status. */
  error?: Error;
  /**
   * Signs the user out of this app, on every portal: destroys all IdentityManager
   * credentials (which asks the portal to revoke the OAuth tokens) and drops any
   * persisted session. The status moves to `signedOut` and `children` unmount.
   * Call it from `children`, such as a sign-out button. Earlier, before the SDK
   * has restored the stored session (e.g. while `connecting`), it can't end the
   * session: it throws, and leaves the session as it is. The same as the
   * standalone `signOut()` export, whose comment has the details.
   */
  signOut: () => void;
  /**
   * Refreshes the token for `resourceUrl` (default: the portal) and resolves to it.
   * In `signedOut`, `signInRequired`, `error` or `unauthorized` it signs in again
   * instead (re-running `authorize`) and resolves to `null`; follow `status` for
   * the outcome. With `signInPrompt="onRequest"`, that sign-in doesn't open the
   * portal's sign-in page: if no session is stored, it lands in `signInRequired` again.
   */
  refresh: (resourceUrl?: string) => Promise<string | null>;
  /**
   * Starts sign-in: reuses a stored session if there is one, else opens the
   * portal's sign-in page. Acts in `signInRequired`, `signedOut` and `error`;
   * does nothing in the other statuses. Follow `status` for the outcome.
   * With `oauthOptions.popup`, call it from a click handler: browsers block a
   * popup that the user didn't open.
   */
  signIn: () => void;
  /**
   * A Session Persistence choice is owed: the user is authenticated and the session
   * is tab-only (e.g. any SSO sign-in, which has no "Keep me signed in" option).
   * The host renders (and times) the prompt, then answers with `persist()` or
   * `dismissPersistencePrompt()`; either one clears this flag.
   */
  persistencePromptPending: boolean;
  /** Keep the session after the tab closes: moves this app's record to localStorage. */
  persist: () => void;
  /** Keep the session for this tab only: it stays in sessionStorage and ends when the tab closes. */
  dismissPersistencePrompt: () => void;
}

export const SessionContext = createContext<ArcGISIdentitySession | null>(null);

/** Its value is created once per provider and never changes identity. */
export const TokenContext = createContext<TokenStore | null>(null);

/** Provided around `children` only, so it is `null` in `fallback`. */
export const PortalContext = createContext<Portal | null>(null);

export function useRequiredContext<T>(context: Context<T | null>, hook: string): T {
  const value = useContext(context);
  if (value === null) {
    throw new Error(`${hook}() must be used inside <ArcGISIdentityProvider>.`);
  }
  return value;
}
