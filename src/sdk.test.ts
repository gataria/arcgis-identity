// Tests sdk.ts directly: how many imports happen can't be seen through the
// provider. Its own file because sdk.ts caches the loaded SDK per module instance.
// Also checks that the fake `Portal` loads with the user (#52).
import { expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { loadSdk } from './sdk.js';

// #13: forgetting a failed import must not stop concurrent loads sharing one.
it('loads made while an import is in flight share it', async () => {
  const first = loadSdk();
  const second = loadSdk();

  expect(second).toBe(first);
  await first;
});

it('once signed in, a Portal loads with the user', async () => {
  const { identityManager, OAuthInfo, Portal } = await loadSdk();
  identityManager.registerOAuthInfos([new OAuthInfo({ appId: 'app-123', portalUrl: 'https://www.arcgis.com' })]);
  arcgis.hasStoredSession('token-1');
  await identityManager.getCredential('https://www.arcgis.com/sharing');

  const portal = new Portal({ url: 'https://www.arcgis.com' });
  await portal.load();

  expect(portal.user?.username).toBe('test-user');
});
