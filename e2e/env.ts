/// <reference types="node" />
import { existsSync } from 'node:fs';

// Local runs keep the portal settings and test account in e2e/.env (gitignored).
// Variables already set in the environment win over the file.
const envFile = new URL('./.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `The real-portal check needs ${name}. Copy e2e/.env.example to e2e/.env and fill it in ` +
        '(see README, "Real-portal check").',
    );
  }
  return value;
}

export const env = {
  portalUrl: (process.env.ARCGIS_PORTAL_URL || 'https://www.arcgis.com').replace(/\/+$/, ''),
  appId: required('ARCGIS_APP_ID'),
  username: required('ARCGIS_USERNAME'),
  password: required('ARCGIS_PASSWORD'),
};

/**
 * Where the host app is served. Keep the port in sync with `preview.port` in
 * host/vite.config.ts. The OAuth app's registered redirect URL must be this
 * URL or a prefix of it: the portal accepts any redirect_uri that extends a
 * registered one.
 */
export const hostUrl = 'http://localhost:5173';
