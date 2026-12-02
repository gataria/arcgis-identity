import { useSyncExternalStore } from 'react';
import { type ArcGISIdentitySession, SessionContext, TokenContext, useRequiredContext } from './context.js';
import type { ArcGISTokenRef } from './tokenStore.js';

/** The session: its status, any error, and the actions that change it. */
export function useArcgisIdentity(): ArcGISIdentitySession {
  return useRequiredContext(SessionContext, 'useArcgisIdentity');
}

/**
 * The token as a stable ref. A token refresh updates `current` without
 * re-rendering the caller, so e.g. an `<arcgis-map>` never flashes.
 *
 * Inside the provider's `children`, synchronous reads always see a token.
 * A deferred read that outlives sign-out throws rather than returning a
 * stale or empty token.
 */
export function useArcgisToken(): ArcGISTokenRef {
  return useRequiredContext(TokenContext, 'useArcgisToken').ref;
}

/** The token as a value: opt in to re-rendering on every token change. */
export function useArcgisTokenValue(): string | null {
  const store = useRequiredContext(TokenContext, 'useArcgisTokenValue');
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
