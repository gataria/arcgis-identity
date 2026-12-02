import { type Context, createContext, useContext } from 'react';
import type { TokenStore } from './tokenStore.js';
import type { ArcGISIdentityStatus } from './types.js';

export interface ArcGISIdentitySession {
  status: ArcGISIdentityStatus;
  error?: Error;
  signOut: () => void;
  /** Refreshes the token for `resourceUrl` (default: the portal); resolves to it, or `null`. */
  refresh: (resourceUrl?: string) => Promise<string | null>;
  /**
   * A "stay signed in?" choice is owed: the user is authenticated and the session
   * is not yet persisted. The host renders (and times) the prompt.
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
