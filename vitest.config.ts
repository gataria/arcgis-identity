import { defineConfig } from 'vitest/config';

const fake = (file: string) => decodeURIComponent(new URL(`./test/arcgis-fake/${file}`, import.meta.url).pathname);

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./test/setup.ts'],
    restoreMocks: true,
    // The only thing faked is the genuinely external ArcGIS SDK: its identity
    // modules resolve to a controllable in-memory fake for every test.
    alias: {
      '@arcgis/core/identity/IdentityManager.js': fake('IdentityManager.ts'),
      '@arcgis/core/identity/OAuthInfo.js': fake('OAuthInfo.ts'),
      '@arcgis/core/config.js': fake('config.ts'),
      '@arcgis/core/portal/Portal.js': fake('Portal.ts'),
    },
  },
});
