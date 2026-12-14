import { describe, expect, it } from 'vitest';
import { createTokenStore } from './tokenStore.js';

describe('token store', () => {
  // The SDK types a credential's token as a string even when it holds none (#10).
  it('treats an empty token as no token, so the ref throws on it like on null', () => {
    const store = createTokenStore();
    store.set('token-1');

    store.set('');

    expect(store.get()).toBeNull();
    expect(() => store.ref.current).toThrow('There is no ArcGIS token');
  });
});
