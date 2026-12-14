/** A read-only ref to the current token. Reading `current` with no token throws. */
export interface ArcGISTokenRef {
  readonly current: string;
}

/**
 * Holds the token outside React state, so a refresh updates readers
 * imperatively and re-renders nothing. Opt-in readers subscribe to changes.
 */
export interface TokenStore {
  get(): string | null;
  set(token: string | null): void;
  subscribe(listener: () => void): () => void;
  readonly ref: ArcGISTokenRef;
}

export function createTokenStore(): TokenStore {
  let token: string | null = null;
  const listeners = new Set<() => void>();

  return {
    get: () => token,
    set(next) {
      // '' is no token either: the SDK types a credential's token as a string
      // even when it holds none (#10).
      const nextToken = next || null;
      if (nextToken === token) return;
      token = nextToken;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ref: {
      get current() {
        if (token === null) {
          throw new Error(
            'There is no ArcGIS token: the session has ended. A deferred read outlived sign-out; ' +
              'read the token when you use it rather than capturing it across async work.',
          );
        }
        return token;
      },
    },
  };
}
