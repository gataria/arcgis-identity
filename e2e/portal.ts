import { type APIResponse, expect, type Locator, type Page, type Response, type Route, test } from '@playwright/test';
import { env } from './env.js';
import type { PortalQueryReport, RecordReport, StorageName } from './host/inspect.js';

/** The origin of the host app the running test's project opens: its `baseURL`. */
function hostOrigin(): string {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error('This project has no baseURL: set one in e2e/playwright.config.ts.');
  return new URL(baseURL).origin;
}

/** Whether `url` is one of the portal's OAuth pages (sign-in, consent), off the host app. */
function atPortal(url: URL, origin: string): boolean {
  return url.origin !== origin && url.pathname.includes('/oauth2/');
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
 * Opens the host app with nothing stored and waits for it to send the browser
 * to the portal's sign-in form. Returns the form's username field. `start`
 * replaces opening the app, e.g. with a click on the app's own "Sign in".
 */
export async function openSignInForm(
  page: Page,
  start: () => Promise<unknown> = () => page.goto('/'),
): Promise<Locator> {
  const origin = hostOrigin();
  await start();
  try {
    await page.waitForURL((url) => atPortal(url, origin));
  } catch {
    throw new Error(`The host app did not send the browser to the portal's sign-in page. ${await describePage(page)}`);
  }
  const username = page.locator('#user_username');
  try {
    await username.waitFor({ state: 'attached' });
  } catch {
    // Most often the portal's own error page: a wrong ARCGIS_APP_ID, or a
    // redirect URL the OAuth app doesn't have registered.
    throw new Error(`The portal showed no sign-in form. ${await describePage(page)}`);
  }
  return username;
}

/**
 * Opens the host app with nothing stored, signs the test account in on the
 * portal's sign-in page, and waits to be sent back. `keepSignedIn` ticks the
 * portal's own "Keep me signed in" first. `start` replaces opening the app, as
 * in `openSignInForm`.
 */
export async function signIn(
  page: Page,
  { keepSignedIn = false, start }: { keepSignedIn?: boolean; start?: () => Promise<unknown> } = {},
): Promise<void> {
  const origin = hostOrigin();
  const username = await openSignInForm(page, start);
  // The sign-in page's element ids this helper relies on, as arcgis.com and an
  // ArcGIS Enterprise portal served them in December 2026. If a portal renames
  // one, update it here:
  // - `#user_username` and `#user_password`: the username and password fields
  //   (`openSignInForm` and `signOutIfSignedIn` also look for `#user_username`);
  // - `#persistUser`: the "Keep me signed in" checkbox;
  // - `#signIn`: the form's submit button;
  // - `#loginTitle`: the header of the collapsed "ArcGIS login" accordion, on a
  //   portal that also offers SSO (see below).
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
    await page.waitForURL((url) => url.origin === origin);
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
  const origin = hostOrigin();
  let trips = 0;
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin && /\/oauth2\/authorize\/?$/.test(url.pathname)) trips++;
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

/** Whether the /logout route has called signOut() since the page loaded, and it returned. */
export function signOutRan(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__host.signOutRan);
}

/** Calls signOut() in the page: the message it threw, or `null` if it didn't throw. */
export function trySignOut(page: Page): Promise<string | null> {
  return page.evaluate(() => window.__host.trySignOut());
}

export function loadPortal(page: Page): Promise<void> {
  return page.evaluate(() => window.__host.loadPortal());
}

export function portalUsername(page: Page): Promise<string | null> {
  return page.evaluate(() => window.__host.portalUsername());
}

export interface PortalQueryRun {
  requests: { withToken: boolean; answer: string }[];
  report: PortalQueryReport | null;
  wentToSignIn: boolean;
}

/**
 * Runs `queryItems` on the kept `Portal`. Reports whether each request carried
 * a token, how the portal answered, and whether the browser went to the
 * sign-in page.
 */
export function queryPortal(page: Page, query: string): Promise<PortalQueryRun> {
  return watchPortalQuery(page, /\/sharing\/rest\/search\/?$/, () =>
    page.evaluate((query) => window.__host.queryPortal(query), query),
  );
}

/** Like `queryPortal`, for `fetchItems` on the kept `Portal`'s `user`. */
export function fetchUserItems(page: Page): Promise<PortalQueryRun> {
  return watchPortalQuery(page, /\/sharing\/rest\/content\/users\//, () =>
    page.evaluate(() => window.__host.fetchUserItems()),
  );
}

async function watchPortalQuery(
  page: Page,
  path: RegExp,
  run: () => Promise<PortalQueryReport>,
): Promise<PortalQueryRun> {
  const trips = countPortalTrips(page);
  const requests: Promise<PortalQueryRun['requests'][number]>[] = [];
  const onResponse = (response: Response) => {
    const url = new URL(response.url());
    if (!path.test(url.pathname)) return;
    const body = new URLSearchParams(response.request().postData() ?? '');
    const withToken = url.searchParams.has('token') || body.has('token');
    requests.push(
      response
        .json()
        .catch(() => null)
        .then((json: { error?: { code?: unknown } } | null) => ({
          withToken,
          answer: `HTTP ${response.status()}${json?.error ? `, error ${json.error.code}` : ''}`,
        })),
    );
  };
  page.on('response', onResponse);
  const report = await Promise.race([
    // Rejects if the browser leaves for the sign-in page.
    run().catch(() => null),
    // The 30 s limit is a guess, for a query that never settles. If a slow
    // portal hits it, the report is `null` with no trip to sign in: raise it.
    page.waitForTimeout(30_000).then(() => null),
  ]);
  page.off('response', onResponse);
  return { requests: await Promise.all(requests), report, wentToSignIn: trips() > 0 };
}

export interface HeldRequest {
  /** Whether the page has sent the request, which is now held. */
  sent(): boolean;
  /** Lets the held request through to the portal. */
  release(): Promise<void>;
}

/**
 * Holds the page's next request to the portal's `/oauth2/token`, from now on,
 * until `release()`. While restoring a stored session, that is the SDK's
 * exchange of its refresh token (_getOAuthToken in @arcgis/core
 * identity/IdentityManagerBase.js).
 */
export async function holdTokenRequest(page: Page): Promise<HeldRequest> {
  const origin = hostOrigin();
  let held: Route | undefined;
  await page.route(
    (url) => url.origin !== origin && /\/oauth2\/token\/?$/.test(url.pathname),
    (route) => {
      held = route;
    },
    { times: 1 },
  );
  return {
    sent: () => held !== undefined,
    release: async () => {
      if (!held) throw new Error('No request to /oauth2/token is held');
      await held.continue();
    },
  };
}

/** Whether `url` is a request to the portal to revoke a session's tokens. */
function isRevokeRequest(url: string): boolean {
  return /\/oauth2\/revokeToken\/?$/.test(new URL(url).pathname);
}

export interface RevokeAnswer {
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

/** What a failure message says when the portal refuses a revoke request for too many. */
export const REVOKE_RATE_LIMITED_ADVICE =
  `It limits how often tokens can be revoked ("Too many revoke token attempts", ${REVOKE_RATE_LIMITED}). This is ` +
  'not a package bug. Wait before running the check again, and run its two parts apart (README, "The portal ' +
  'limits how often tokens can be revoked").';

/**
 * The portal's answer to the next request to revoke tokens, from now on.
 * Rejects if none comes in time.
 */
export async function nextRevokeAnswer(page: Page): Promise<RevokeAnswer> {
  return readRevokeAnswer(await page.waitForResponse((response) => isRevokeRequest(response.url())));
}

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
 * a trip to the portal finish: if the scenario didn't sign out first, the
 * portal can sign the user straight back in from its own session (#34). Then waits for the portal to answer the SDK's
 * request to revoke the tokens, which the SDK sends without waiting
 * (OAuthCredential.destroy in @arcgis/core), so closing the page can't cut it
 * short, and checks that the portal revoked them.
 */
export async function signOutIfSignedIn(page: Page): Promise<void> {
  const signOutButton = page.getByRole('button', { name: 'Sign out' });
  const settled = signOutButton
    .or(page.getByTestId('status').filter({ hasText: /^(signedOut|signInRequired|unauthorized|error)$/ }))
    .or(page.locator('#user_username'));
  // Not settled in time (e.g. a portal error page): there is nothing to click.
  await settled
    .first()
    .waitFor({ state: 'attached' })
    .catch(() => {});
  if (!(await signOutButton.isVisible())) return;
  const revoked = nextRevokeAnswer(page);
  await signOutButton.click();
  let answer: RevokeAnswer;
  try {
    answer = await revoked;
  } catch {
    // Not Playwright missing it: it sees the answer to the SDK's `keepalive`
    // request in Chromium (seen on an ArcGIS Enterprise portal, December 2026).
    throw new Error(
      'Clean-up signed out, but saw no answer to a request to revoke the tokens: the SDK sent none, so a live ' +
        'refresh token may be left on the test account.',
    );
  }
  if (!answer.success && answer.text.includes(REVOKE_RATE_LIMITED)) {
    throw new Error(
      'Clean-up signed out, but the portal refused to revoke the tokens, so a live refresh token is left on the ' +
        `test account. ${REVOKE_RATE_LIMITED_ADVICE} This failure is in clean-up, after the scenario: if it is the ` +
        'only error, the scenario itself passed.',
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
 * How to recognise the SDK's chunks in a host app's production build, whichever
 * bundler made it: by the class names the SDK's identity modules register
 * (`@subclass` in @arcgis/core identity/IdentityManager.js and
 * identity/OAuthInfo.js), which survive minification. File names won't do:
 * Turbopack names chunks by a hash alone. config.js and Portal.js,
 * which `loadSdk` also imports, aren't looked for: blocking these two already
 * makes the import fail. If none match, check whether the SDK renamed these classes.
 */
const SDK_CLASS_NAMES = ['esri.identity.IdentityManager', 'esri.identity.OAuthInfo'];

/**
 * Routes the host app's scripts through `onSdkChunk` when they hold one of
 * the SDK's modules, and lets the rest through. Returns the route's matcher and
 * handler, for `page.unroute`, and the SDK chunks' URLs seen so far.
 */
async function routeSdkChunks(page: Page, onSdkChunk: (route: Route, response: APIResponse) => Promise<void>) {
  const origin = hostOrigin();
  const urls = new Set<string>();
  const isHostScript = (url: URL) => url.origin === origin && url.pathname.endsWith('.js');
  const handler = async (route: Route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (!SDK_CLASS_NAMES.some((name) => body.includes(name))) return route.fulfill({ response });
    urls.add(route.request().url());
    return onSdkChunk(route, response);
  };
  await page.route(isHostScript, handler);
  return { urls, unroute: () => page.unroute(isHostScript, handler) };
}

/** Counts the SDK chunks the host app downloads, from now on. */
export async function countSdkChunks(page: Page): Promise<() => number> {
  const { urls } = await routeSdkChunks(page, (route, response) => route.fulfill({ response }));
  return () => urls.size;
}

export interface SdkChunks {
  /**
   * How many requests for the SDK's chunks were blocked so far. More than none
   * shows `SDK_CLASS_NAMES` still finds the build's SDK chunks: if it doesn't,
   * the SDK loads and nothing fails.
   */
  blocked(): number;
  /** Lets requests for the SDK's chunks through again, and starts counting them. */
  unblock(): Promise<void>;
  /**
   * How many requests for the SDK's chunks the page made since `unblock`. None,
   * after `refresh()`, means the browser or the build's chunk loader kept the
   * failed chunk instead of downloading it again.
   */
  requestedSinceUnblock(): number;
}

/** Blocks the host app's requests for the SDK's chunks, from now on, as if the network failed. */
export async function blockSdkChunks(page: Page): Promise<SdkChunks> {
  let blocked = 0;
  let requested = 0;
  const { urls, unroute } = await routeSdkChunks(page, (route) => {
    blocked++;
    return route.abort('internetdisconnected');
  });
  return {
    blocked: () => blocked,
    unblock: async () => {
      await unroute();
      page.on('request', (request) => {
        if (urls.has(request.url())) requested++;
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
