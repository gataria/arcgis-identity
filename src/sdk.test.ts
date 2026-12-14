// Tests sdk.ts directly: how many imports happen can't be seen through the
// provider. Its own file because sdk.ts caches the loaded SDK per module instance.
import { expect, it } from 'vitest';
import { loadSdk } from './sdk.js';

// #13: forgetting a failed import must not stop concurrent loads sharing one.
it('loads made while an import is in flight share it', async () => {
  const first = loadSdk();
  const second = loadSdk();

  expect(second).toBe(first);
  await first;
});
