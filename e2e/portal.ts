import { expect, type Page, type Response, type Route } from '@playwright/test';
import { env, hostUrl } from './env.js';
import type { RecordReport, StorageName } from './host/inspect.js';

const hostOrigin = new URL(hostUrl).origin;

/** Whether `url` is one of the portal's OAuth pages (sign-in, consent), off the host app. */
function atPortal(url: URL): boolean {
  return url.origin !== hostOrigin && url.pathname.includes('/oauth2/');
}

/**
 * Where the page is and what it shows, for failure messages. The query string
 * is dropped: on the host app it can hold the OAuth `code`.
 */
export async function describePage(page: Page): Promise<string> {
  const url = new URL(page.url());
  const text = await page
    .locator('body')
    // biome-ignore lint/performance/useDomNodeTextContent: the visible text; textContent would add the portal page's inline scripts.
    .innerText({ timeout: 2_000 }) // Short: a failure message shouldn't wait long on a page it can't read.
    .catch(() => '(unreadable)');
  return `The page is at ${url.origin}${url.pathname}, showing: ${text.replace(/\s+/g, ' ').trim().slice(0, 300)}`;
}

/**
 * Opens the host app with nothing stored, signs the test account in on the
 * portal's sign-in page, and waits to be sent back. `keepSignedIn` ticks the
 * portal's own "Keep me signed in" first.
 */
export async function signIn(page: Page, { keepSignedIn = false } = {}): Promise<void> {
  await page.goto('/');
  try {
    await page.waitForURL(atPortal);
  } catch {
    throw new Error(`The host app did not send the browser to the portal's sign-in page. ${await describePage(page)}`);
  }
  // The sign-in page's element ids this helper relies on, as arcgis.com and an
  // ArcGIS Enterprise portal served them in December 2026. If a portal renames
  // one, update it here:
  // - `#user_username` and `#user_password`: the username and password fields
  //   (`signOutIfSignedIn` also looks for `#user_username`);
  // - `#persistUser`: the "Keep me signed in" checkbox;
  // - `#signIn`: the form's submit button;
  // - `#loginTitle`: the header of the collapsed "ArcGIS login" accordion, on a
  //   portal that also offers SSO (see below).
  const username = page.locator('#user_username');
  try {
    await username.waitFor({ state: 'attached' });
  } catch {
    // Most often the portal's own error page: a wrong ARCGIS_APP_ID, or a
    // redirect URL the OAuth app doesn't have registered.
    throw new Error(`The portal showed no sign-in form. ${await describePage(page)}`);
  }
  // A portal that also offers SSO folds the form into a collapsed "ArcGIS
  // login" accordion: open it by clicking its header, as a user would.
  if (!(await username.isVisible())) await page.locator('#loginTitle').click();
  await username.fill(env.username);
  await page.locator('#user_password').fill(env.password);
  if (keepSignedIn) {
    try {
      await page.locator('#persistUser').check();
    } catch {
      throw new Error(
        'The portal\'s sign-in page has no "Keep me signed in" checkbox (#persistUser): has the portal renamed it ' +
          `(update the ids above), or does its organization hide it? ${await describePage(page)}`,
      );
    }
  }
  await page.locator('#signIn').click();
  try {
    await page.waitForURL((url) => url.origin === hostOrigin);
  } catch {
    throw new Error(
      'Signing in at the portal did not return to the host app. Does the test account need MFA or SSO, ' +
        `or did the portal show a consent page or a changed form? ${await describePage(page)}`,
    );
  }
}

/**
 * Counts the browser's trips to the portal to sign in, from now on: its
 * requests to the portal's `/oauth2/authorize`. Count requests, not page
 * loads: the SDK doesn't set `OAuthInfo.forceLogin`, so a portal that still
 * has its own login cookie can redirect straight back without showing a page.
 */
export function countPortalTrips(page: Page): () => number {
  let trips = 0;
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== hostOrigin && /\/oauth2\/authorize\/?$/.test(url.pathname)) trips++;
  });
  return () => trips;
}

/**
 * Counts the page's loads, from now on: its main frame's requests for a new
 * document, such as a reload or a trip to the portal. Changes within the same
 * document (`history.pushState`, a new `#hash`) don't count. The failed-import
 * scenario (#31) uses it to show that `refresh()` signed in again without
 * reloading the page, since a reload would import the SDK afresh anyway.
 */
export function countPageLoads(page: Page): () => number {
  let loads = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads++;
  });
  return () => loads;
}

/**
 * This app's record in the SDK's storage entry, as the host app reports it:
 * its shape and whether `holdsSession` accepts it, never its values.
 */
export function storedRecord(page: Page, storage: StorageName): Promise<RecordReport | undefined> {
  return page.evaluate((storage) => window.__host.storedRecord(storage), storage);
}

/** Rewrites the stored record's `expires` to `minutesLeft` from now, and reports the result. */
export function setMinutesLeft(page: Page, storage: StorageName, minutesLeft: number): Promise<RecordReport> {
  return page.evaluate(([storage, minutesLeft]) => window.__host.setMinutesLeft(storage, minutesLeft), [
    storage,
    minutesLeft,
  ] as const);
}

/** See `holdTokens` in host/inspect.ts: the tokens stay in the page. */
export function holdTokens(page: Page, storage: StorageName): Promise<void> {
  return page.evaluate((storage) => window.__host.holdTokens(storage), storage);
}

/** Whether the portal still accepts the refresh token `holdTokens` kept. */
export function portalAcceptsHeldRefreshToken(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__host.portalAcceptsHeldRefreshToken());
}

/** Whether the portal still accepts the access token `holdTokens` kept. */
export function portalAcceptsHeldAccessToken(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__host.portalAcceptsHeldAccessToken());
}

/** Whether the host app has rendered the provider's `children` since the page loaded. */
export function childrenRendered(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__host.childrenRendered);
}

/** Whether `url` is a request to the portal to revoke a session's tokens. */
function isRevokeRequest(url: string): boolean {
  return /\/oauth2\/revokeToken\/?$/.test(new URL(url).pathname);
}

interface RevokeAnswer {
  /** Whether the portal answered `{"success": true}`. */
  success: boolean;
  /** Its HTTP status and body, for failure messages. */
  text: string;
}

/**
 * The portal's answer to a request to revoke tokens. The body holds no token,
 * only `{"success": true}` or an error object (see "/revokeToken" in the
 * ArcGIS REST API reference).
 */
async function readRevokeAnswer(response: Response): Promise<RevokeAnswer> {
  const body = await response.text().catch(() => null);
  if (body === null) return { success: false, text: `HTTP ${response.status()} (body unreadable)` };
  let success = false;
  try {
    success = (JSON.parse(body) as { success?: unknown } | null)?.success === true;
  } catch {}
  // Cut short: a failure message should stay readable whatever comes back.
  return { success, text: `HTTP ${response.status()} ${body.replace(/\s+/g, ' ').trim().slice(0, 200)}` };
}

/**
 * The message code of the portal's answer when it refuses a revoke request
 * because it has had too many ("Too many revoke token attempts. Please try
 * again later."), as an ArcGIS Enterprise portal sent it in December 2026. The
 * revokeToken reference doesn't document this limit, its size or its window.
 */
export const REVOKE_RATE_LIMITED = 'GWM_0020';

/**
 * Records the portal's answers to requests to revoke tokens, from now on. The
 * returned function lists the answers so far, for failure messages.
 */
export function recordRevokeAnswers(page: Page): () => Promise<string> {
  const answers: Promise<RevokeAnswer>[] = [];
  page.on('response', (response) => {
    if (isRevokeRequest(response.url())) answers.push(readRevokeAnswer(response));
  });
  return async () => (answers.length ? (await Promise.all(answers)).map(({ text }) => text).join('; ') : 'none seen');
}

/**
 * Clean-up for the end of a scenario: signs the test account out if the host
 * app is signed in, so runs don't leave live refresh tokens on it. First lets
 * a trip to the portal finish: the portal can sign the user straight back in
 * from its own session (#34). Then waits for the portal to answer the SDK's
 * request to revoke the tokens, which the SDK sends without waiting
 * (OAuthCredential.destroy in @arcgis/core), so closing the page can't cut it
 * short, and checks that the portal revoked them.
 */
export async function signOutIfSignedIn(page: Page): Promise<void> {
  const signOutButton = page.getByRole('button', { name: 'Sign out' });
  const settled = signOutButton
    .or(page.getByTestId('status').filter({ hasText: /^(signedOut|unauthorized|error)$/ }))
    .or(page.locator('#user_username'));
  // Not settled in time (e.g. a portal error page): there is nothing to click.
  await settled
    .first()
    .waitFor({ state: 'attached' })
    .catch(() => {});
  if (!(await signOutButton.isVisible())) return;
  const revoked = page.waitForResponse((response) => isRevokeRequest(response.url()));
  await signOutButton.click();
  let answer: RevokeAnswer;
  try {
    answer = await readRevokeAnswer(await revoked);
  } catch {
    // Not Playwright missing it: it sees the answer to the SDK's `keepalive`
    // request in Chromium (seen on an ArcGIS Enterprise portal, December 2026).
    throw new Error(
      'Clean-up signed out, but saw no answer to a request to revoke the tokens: the SDK sent none, so a live ' +
        'refresh token may be left on the test account.',
    );
  }
  if (!answer.success) {
    throw new Error(
      `Clean-up signed out, but the portal did not revoke the tokens. It answered: ${answer.text}. A live refresh ` +
        'token is left on the test account.',
    );
  }
}

/**
 * The chunks of the host app's production build that `loadSdk` imports, one
 * per SDK module in src/sdk.ts, as Vite 8 named them in December 2026. The
 * hash after the name changes with every build.
 */
const SDK_CHUNK = /\/assets\/(IdentityManager|OAuthInfo|config)-[\w-]+\.js$/;

export interface SdkChunks {
  /**
   * How many requests for the SDK's chunks were blocked so far. More than none
   * shows `SDK_CHUNK` still matches the build's chunks: if it doesn't, the SDK
   * loads and nothing fails.
   */
  blocked(): number;
  /** Lets requests for the SDK's chunks through again, and starts counting them. */
  unblock(): Promise<void>;
  /**
   * How many requests for the SDK's chunks the page made since `unblock`. None,
   * after `refresh()`, means the browser kept the failed import instead of
   * downloading it again.
   */
  requestedSinceUnblock(): number;
}

/** Blocks the host app's requests for the SDK's chunks, from now on, as if the network failed. */
export async function blockSdkChunks(page: Page): Promise<SdkChunks> {
  let blocked = 0;
  let requested = 0;
  const isSdkChunk = (url: URL) => url.origin === hostOrigin && SDK_CHUNK.test(url.pathname);
  const block = (route: Route) => {
    blocked++;
    return route.abort('internetdisconnected');
  };
  await page.route(isSdkChunk, block);
  return {
    blocked: () => blocked,
    unblock: async () => {
      await page.unroute(isSdkChunk, block);
      page.on('request', (request) => {
        if (isSdkChunk(new URL(request.url()))) requested++;
      });
    },
    requestedSinceUnblock: () => requested,
  };
}

/** Waits for the provider to show `status`; on failure, says where the page is instead. */
export async function expectStatus(page: Page, status: string): Promise<void> {
  try {
    await expect(page.getByTestId('status')).toHaveText(status);
  } catch {
    throw new Error(`The provider did not reach \`${status}\`. ${await describePage(page)}`);
  }
}
