import { type Context, createContext, useContext } from 'react';
import type { TokenStore } from './tokenStore.js';
import type { ArcGISIdentityStatus } from './types.js';

export interface ArcGISIdentitySession {
  status: ArcGISIdentityStatus;
  error?: Error;
  signOut: () => void;
  /**
   * Refreshes the token for `resourceUrl` (default: the portal) and resolves to it.
   * In `signedOut`, `error` or `unauthorized` it signs in again instead (re-running
   * `authorize`) and resolves to `null`; follow `status` for the outcome.
   */
  refresh: (resourceUrl?: string) => Promise<string | null>;
  /**
   * A Session Persistence choice is owed: the user is authenticated and the session
   * is tab-only (e.g. any SSO sign-in, which has no "Keep me signed in" option).
   * The host renders (and times) the prompt.
   */
  persistencePromptPending: boolean;
  /** Keep the session after the tab closes: moves it to localStorage. */
  persist: () => void;
  /** Keep the session for this tab only. */
  dismissPersistencePrompt: () => void;
}

export const SessionContext = createContext<ArcGISIdentitySession | null>(null);

/** Its value is created once per provider and never changes identity. */
export const TokenContext = createContext<TokenStore | null>(null);

export function useRequiredContext<T>(context: Context<T | null>, hook: string): T {
  const value = useContext(context);
  if (value === null) {
    throw new Error(`${hook}() must be used inside <ArcGISIdentityProvider>.`);
  }
  return value;
}
