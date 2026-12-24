// The real-portal check (#15): the package and the real SDK against a real
// portal, for the drift the SDK fake can't see. Run before every release: see
// README, "Real-portal check".
//
// The persistence scenarios (#28) check what Session Persistence copies from
// the SDK. Each failure message names where to fix it: the SDK fake
// (test/arcgis-fake/IdentityManager.ts), src/persistence.ts, or the README's
// release step 2 (the SDK internals to re-check).
//
// The sign-out scenarios (#29, #38) check that signOut() ends a persisted
// session on a real portal, from a sign-out button and on a /logout route, and
// that while the provider is `connecting` it throws and leaves the session
// alone. Each failure says what was left behind (a stored session or an
// unrevoked token) and, like the persistence scenarios, where to fix it.
//
// The failed-import scenario (#31, #40) checks that `refresh()` from `error`
// loads the SDK again once its chunks download, without a reload. Whether a
// failed download is tried again is up to the browser and the bundler, not the
// package. So it also runs on the two Next builds (`@next-host`), and the
// Vite build, whose native import() leaves it to the browser, also runs it
// in Firefox and WebKit (`@every-browser`, see playwright.config.ts).
//
// The `signInPrompt="onRequest"` scenario (#16) checks what the SDK fake can't
// show: that the page the portal sends the browser back to finishes signing in
// without opening the portal's sign-in page again, and that a /logout route
// opened while signed out stays in the app.
//
// The persist() scenario also checks that useArcgisPortal()'s user is the test
// account, after an interactive sign-in and after a restored session (#53). It
// is checked there because that scenario does both, so it adds no revoke request.
//
// The `Portal` scenario (#52) checks that a loaded `Portal` has the signed-in
// user, keeps it after sign-out, and then queries without a token.
//
// The smoke test (#42) checks that a host app loads the SDK, that
// SDK_CLASS_NAMES finds its chunks, and that the app sends the browser to the
// portal's sign-in page, without signing in. It runs on all three builds.
import { expect, type Page, test } from '@playwright/test';
import { SIGN_OUT_BEFORE_RESTORE } from '../src/actions.js';
import { sessionRecord, spentSignInRecord } from '../test/arcgis-fake/IdentityManager.js';
import { env } from './env.js';
import { shapeOf } from './host/inspect.js';
import {
  blockSdkChunks,
  countPageLoads,
  countPortalTrips,
  countSdkChunks,
  describePage,
  expectStatus,
  fetchUserItems,
  holdTokenRequest,
  holdTokens,
  loadPortal,
  nextRevokeAnswer,
  openSignInForm,
  portalAcceptsHeldAccessToken,
  portalAcceptsHeldRefreshToken,
  portalUsername,
  queryPortal,
  REVOKE_RATE_LIMITED,
  REVOKE_RATE_LIMITED_ADVICE,
  type RevokeAnswer,
  recordRevokeAnswers,
  setMinutesLeft,
  signIn,
  signOutIfSignedIn,
  signOutRan,
  storedRecord,
  trySignOut,
} from './portal.js';

const persistencePrompt = (page: Page) => page.getByTestId('persistence-prompt');

test.afterEach(async ({ page }) => {
  await signOutIfSignedIn(page);
});

/**
 * Expects no session for this app in storage after `signOut()`, which ran
 * where `where` says. A "Keep me signed in" sign-in leaves an empty record in
 * sessionStorage (#8), and sign-out doesn't remove it: only a record that
 * holds a session counts. `fix`, if given, replaces the usual advice on where
 * to fix it.
 */
async function expectNoStoredSession(page: Page, where: string, fix?: string): Promise<void> {
  expect(
    await storedRecord(page, 'localStorage'),
    `signOut() ${where} left this app's record in localStorage. ` +
      (fix ?? 'Check signOut() in src/actions.ts and forgetPersistedSession in src/persistence.ts.'),
  ).toBeUndefined();
  expect(
    (await storedRecord(page, 'sessionStorage'))?.holdsSession ?? false,
    `signOut() ${where} left a session in sessionStorage. ` +
      (fix ??
        'The SDK fake does not model a session there: model it, then make signOut() in src/actions.ts remove it.'),
  ).toBe(false);
}

/**
 * Loads the host app with `load` after a sign-out, and expects it to go to the
 * portal to sign in rather than restore a session from storage. It doesn't
 * check what the portal does next. In #34, ArcGIS Online and ArcGIS Enterprise
 * showed their sign-in form after a sign-out, but no Esri doc promises that.
 */
async function expectSignInAtPortal(page: Page, load: () => Promise<unknown>, whyNot: string): Promise<void> {
  const trips = countPortalTrips(page);
  await load();
  try {
    await expect.poll(trips).toBeGreaterThan(0);
  } catch {
    throw new Error(`${whyNot} ${await describePage(page)}`);
  }
}

/**
 * Reloads and expects the stored session to be restored, without a trip to
 * the portal. If there was one, fails with `whyNot`, even when the portal
 * showed its sign-in form and the provider never reached `authenticated`.
 */
async function expectRestoredOnReload(page: Page, whyNot: string): Promise<void> {
  const trips = countPortalTrips(page);
  await page.reload();
  try {
    await expectStatus(page, 'authenticated');
  } catch (error) {
    if (trips() > 0) throw new Error(whyNot);
    throw error;
  }
  expect(trips(), whyNot).toBe(0);
}

/** Expects the user of `useArcgisPortal()`'s `Portal` to be the test account, after `signIn` (#53). */
async function expectPortalUser(page: Page, signIn: string): Promise<void> {
  const username = await page.getByTestId('portal-user').textContent();
  expect(
    username?.toLowerCase(),
    `After ${signIn}, the user of useArcgisPortal()'s Portal is not the test account: check where ` +
      'src/ArcGISIdentityProvider.tsx creates and loads the Portal.',
  ).toBe(env.username.toLowerCase());
}

test('signs in from no stored session and lands on `authenticated`', async ({ page }) => {
  await signIn(page);
  await expectStatus(page, 'authenticated');
  await expect(page.getByTestId('has-token')).toHaveText('yes');
});

test('the host app loads the SDK and sends the browser to the portal to sign in', { tag: '@next-host' }, async ({
  page,
}) => {
  const sdkChunks = await countSdkChunks(page);
  await openSignInForm(page);
  expect(
    sdkChunks(),
    "None of the host app's scripts held the SDK's identity modules: has the SDK renamed the classes in " +
      'SDK_CLASS_NAMES (e2e/portal.ts)?',
  ).toBeGreaterThan(0);
});

test('a tab-only sign-in stores the record the package and the SDK fake expect', async ({ page }) => {
  await signIn(page);
  await expectStatus(page, 'authenticated');

  const record = await storedRecord(page, 'sessionStorage');
  if (!record) {
    throw new Error(
      "No record at this app's [authNamespace][portalUrl] in sessionStorage's esriJSAPIOAuth: has the SDK " +
        "changed its storage key or layout? Re-check them as in the README's release step 2, then STORAGE_KEY in " +
        'src/persistence.ts and the SDK fake.',
    );
  }
  expect(
    record.shape,
    "The SDK's session record changed shape: update SessionRecord in the SDK fake, then re-check holdsSession " +
      "in src/persistence.ts (the README's release step 2).",
  ).toEqual(shapeOf(sessionRecord(env.appId)));
  expect(
    record.holdsSession,
    "holdsSession in src/persistence.ts rejects the SDK's fresh record: re-check it against OAuthCredential.isValid.",
  ).toBe(true);
  expect(
    (await storedRecord(page, 'localStorage'))?.holdsSession ?? false,
    'A sign-in without "Keep me signed in" saved a session to localStorage: the SDK fake saves it to ' +
      'sessionStorage (saveSignInRecords).',
  ).toBe(false);
  await expect(
    persistencePrompt(page),
    'The persistence prompt is not owed for a tab-only session: check isTabOnly in src/persistence.ts.',
  ).toHaveText('pending');
});

test('"Keep me signed in" saves to localStorage and leaves the empty sessionStorage record (#8)', async ({ page }) => {
  await signIn(page, { keepSignedIn: true });
  await expectStatus(page, 'authenticated');

  expect(
    (await storedRecord(page, 'localStorage'))?.holdsSession ?? false,
    'A "Keep me signed in" sign-in saved no session to localStorage: the SDK fake does (saveSignInRecords).',
  ).toBe(true);
  const leftover = await storedRecord(page, 'sessionStorage');
  expect(
    leftover?.shape,
    'The record a "Keep me signed in" sign-in leaves in sessionStorage is not the SDK fake\'s spentSignInRecord: ' +
      'update the fake.',
  ).toEqual(shapeOf(spentSignInRecord(env.appId)));
  expect(
    leftover?.holdsSession,
    'holdsSession in src/persistence.ts accepts the empty record the SDK leaves in sessionStorage.',
  ).toBe(false);
  await expect(
    persistencePrompt(page),
    'The persistence prompt is owed for a session already in localStorage: check isTabOnly in src/persistence.ts.',
  ).toHaveText('none');
});

// This scenario leaves a live refresh token on the test account each run, and
// the clean-up can't reach it. The last reload doesn't restore the stored
// record: the SDK neither restores nor deletes a record that fails its isValid
// (#24), and goes to the portal instead. Only the record's `expires` was
// rewritten, so its refresh token stays live on the portal until it really
// expires (the SDK asks for two weeks, OAuthInfo.expiration; a portal can set
// a shorter limit). In real use, `expires` is the refresh token's real expiry,
// so a record the SDK refuses holds a token that expires within the margin
// anyway. After that trip, either:
// - the portal shows its sign-in form: the app isn't signed in, so there is no
//   "Sign out" to click;
// - or the portal signs the user straight back in from its own session (#34):
//   the SDK writes the new session over the old record, and the clean-up
//   revokes only the new one.
// signOut() can't revoke the old token either: destroyCredentials() revokes
// only the credentials the SDK holds, and the SDK never loaded this one.
// Revoking the token before that reload would weaken the check: if the SDK did
// restore the record, it would fail to refresh the revoked token and also go
// to the portal, so the scenario would pass anyway.
test('the SDK restores a stored record that holdsSession accepts, and not one inside the expiry margin (#24)', async ({
  page,
}) => {
  await signIn(page);
  await expectStatus(page, 'authenticated');
  const margin = await page.evaluate(() => window.__host.minTimeUntilExpiration());
  // A safety margin, not a measurement: 5 minutes either side of the SDK's
  // margin is far longer than a reload, so the record can't cross it meanwhile.
  const outside = margin + 5;
  const inside = margin - 5;
  const mismatch =
    "holdsSession in src/persistence.ts no longer follows OAuthCredential.isValid: fix it and the SDK fake's " +
    "isValid (the README's release step 2).";

  expect((await setMinutesLeft(page, 'sessionStorage', outside)).holdsSession, mismatch).toBe(true);
  await expectRestoredOnReload(page, `The SDK did not restore a record with ${outside} minutes left. ${mismatch}`);

  expect((await setMinutesLeft(page, 'sessionStorage', inside)).holdsSession, mismatch).toBe(false);
  const trips = countPortalTrips(page);
  await page.reload();
  try {
    await expect.poll(trips).toBeGreaterThan(0);
  } catch {
    // Either the SDK restored the record, or the reload never started sign-in
    // (e.g. the provider landed on `error`): the page tells which.
    throw new Error(
      `The SDK restored a record with only ${inside} minutes left, or the reload never started sign-in. ${mismatch} ` +
        (await describePage(page)),
    );
  }
});

test('persist(), reload, and still signed in without going back through the portal', async ({ page }) => {
  await signIn(page);
  await expectStatus(page, 'authenticated');
  await expectPortalUser(page, 'an interactive sign-in');
  await page.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(
    persistencePrompt(page),
    'persist() did not clear the persistence prompt: check `persist` in src/ArcGISIdentityProvider.tsx.',
  ).toHaveText('none');
  expect(
    (await storedRecord(page, 'localStorage'))?.holdsSession ?? false,
    'persist() saved no session to localStorage: check persistSession in src/persistence.ts.',
  ).toBe(true);
  expect(
    await storedRecord(page, 'sessionStorage'),
    'persist() left the record in sessionStorage: check persistSession in src/persistence.ts.',
  ).toBeUndefined();

  await expectRestoredOnReload(
    page,
    'The reload went back to the portal: the SDK did not restore the session from localStorage, as the SDK fake ' +
      'does (getCredential).',
  );
  await expectPortalUser(page, 'restoring the stored session');
  await expect(
    persistencePrompt(page),
    'The persistence prompt came back for a persisted session: check isTabOnly in src/persistence.ts.',
  ).toHaveText('none');
  // #15's open question: the SDK fake assumes the SDK doesn't write a restored
  // session back to sessionStorage.
  expect(
    await storedRecord(page, 'sessionStorage'),
    'The SDK wrote the restored session back to sessionStorage, which the SDK fake does not model: model it, and ' +
      "add the test #10's last criterion asks for (signOut() reads the active portal when `destroy` runs).",
  ).toBeUndefined();
});

test('signOut() ends a persisted session: storage emptied, tokens revoked', async ({ page }) => {
  await signIn(page, { keepSignedIn: true });
  await expectStatus(page, 'authenticated');
  await holdTokens(page, 'localStorage');
  // Without these, a rejection after sign-out could be a malformed request.
  expect(
    await portalAcceptsHeldRefreshToken(page),
    "The portal rejects the signed-in session's refresh token: fix the request in portalAcceptsHeldRefreshToken " +
      "(e2e/host/inspect.ts) to match the SDK's own (_getOAuthToken in @arcgis/core identity/IdentityManagerBase.js).",
  ).toBe(true);
  expect(
    await portalAcceptsHeldAccessToken(page),
    "The portal rejects the signed-in session's access token: fix the request in portalAcceptsHeldAccessToken " +
      '(e2e/host/inspect.ts).',
  ).toBe(true);

  const revokeAnswers = recordRevokeAnswers(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  try {
    await expectStatus(page, 'signedOut');
  } catch {
    throw new Error(
      'signOut() from the app did not move the provider to `signedOut`: check the `destroy` listener in ' +
        `src/ArcGISIdentityProvider.tsx. ${await describePage(page)}`,
    );
  }
  await expectNoStoredSession(page, 'from the app');
  // The portal's answers are the proof, not the SDK's revoke request: the
  // portal answers that request with success even for a token it didn't
  // revoke (see "/revokeToken" in the ArcGIS REST API reference). Polled, not
  // asked once, in case the portal takes a moment to apply the revocation.
  const expectRejected = async (token: string, portalAccepts: () => Promise<boolean>) => {
    try {
      await expect.poll(portalAccepts).toBe(false);
    } catch {
      const answers = await revokeAnswers();
      if (answers.includes(REVOKE_RATE_LIMITED)) {
        throw new Error(`The portal refused to revoke the tokens. ${REVOKE_RATE_LIMITED_ADVICE}`);
      }
      throw new Error(
        `The portal still accepts the ${token} after signOut(). It answered the SDK's revoke request with: ` +
          `${await revokeAnswers()}. signOut() relies on that request alone to revoke the tokens: if there was ` +
          'none, check that destroyCredentials() in signOut() (src/actions.ts) still sends it ' +
          '(OAuthCredential.destroy in @arcgis/core).',
      );
    }
  };
  await expectRejected('refresh token', () => portalAcceptsHeldRefreshToken(page));
  // The reference also says revoking a refresh token revokes the access
  // tokens issued from it.
  await expectRejected('access token', () => portalAcceptsHeldAccessToken(page));

  await expectSignInAtPortal(
    page,
    () => page.reload(),
    'After signOut(), a reload did not go to the portal to sign in, so a session was restored from storage: ' +
      'check what signOut() in src/actions.ts leaves there.',
  );
});

test('signOut() while the provider is `connecting` throws, and leaves the stored session (#10, #36, #38)', async ({
  page,
}) => {
  await signIn(page, { keepSignedIn: true });
  await expectStatus(page, 'authenticated');

  // Held, the refresh-token exchange keeps the provider `connecting` with the
  // SDK loaded, the portal registered and the stored session read, but no
  // credential restored from it yet: the case signOut()'s
  // SIGN_OUT_BEFORE_RESTORE guard is for.
  const tokenRequest = await holdTokenRequest(page);
  const trips = countPortalTrips(page);
  await page.reload();
  try {
    await expect.poll(tokenRequest.sent).toBe(true);
  } catch {
    throw new Error(
      'Restoring the stored session sent no request to /oauth2/token: has the SDK stopped exchanging the refresh ' +
        'token while restoring (getCredential)? Then this scenario needs another way to catch the provider ' +
        `\`connecting\`. ${await describePage(page)}`,
    );
  }
  await expectStatus(page, 'connecting');

  const thrown = await trySignOut(page);
  expect(
    thrown,
    "signOut() before the SDK restored the stored session did not throw the guard's error: check the guard in " +
      'signOut() (src/actions.ts), and whether the SDK now holds a credential before it exchanges the refresh ' +
      'token (getCredential in @arcgis/core identity/IdentityManagerBase.js; the SDK fake models it in ' +
      'restoreOrSignIn).',
  ).toBe(SIGN_OUT_BEFORE_RESTORE);

  await tokenRequest.release();
  try {
    await expectStatus(page, 'authenticated');
  } catch {
    throw new Error(
      'After signOut() threw, the provider did not restore the stored session: check that signOut() in ' +
        'src/actions.ts throws before it touches storage, then the sign-in effect in ' +
        `src/ArcGISIdentityProvider.tsx. ${await describePage(page)}`,
    );
  }
  expect(
    trips(),
    'After signOut() threw, the provider went to the portal to sign in rather than restore the stored session: ' +
      'check that signOut() in src/actions.ts throws before it touches storage.',
  ).toBe(0);
  expect(
    (await storedRecord(page, 'localStorage'))?.holdsSession ?? false,
    'After signOut() threw, the stored session is gone from localStorage: check that signOut() in src/actions.ts ' +
      'throws before it touches storage.',
  ).toBe(true);
});

test(
  'a failed SDK import loads again on refresh(), without a reload (#31)',
  { tag: ['@every-browser', '@next-host'] },
  async ({ page, browser, browserName }, testInfo) => {
    // Signs in with "Keep me signed in" first, so `refresh()` can restore the
    // stored session. With nothing stored, it would go to the portal. That trip
    // is itself a page load that imports the SDK afresh, so it couldn't show
    // whether the failed import was retried.
    await signIn(page, { keepSignedIn: true });
    await expectStatus(page, 'authenticated');

    const sdkChunks = await blockSdkChunks(page);
    await page.reload();
    try {
      await expect.poll(sdkChunks.blocked).toBeGreaterThan(0);
    } catch {
      throw new Error(
        "The reload requested none of the SDK's chunks: has the SDK renamed the classes in SDK_CLASS_NAMES " +
          '(e2e/portal.ts)?',
      );
    }
    await expectStatus(page, 'error');

    await sdkChunks.unblock();
    const trips = countPortalTrips(page);
    const pageLoads = countPageLoads(page);
    await page.getByRole('button', { name: 'Try again' }).click();
    const wentToPortal =
      'refresh() went back to the portal instead of restoring the stored session: check `restoreSession` and the ' +
      'sign-in effect in src/ArcGISIdentityProvider.tsx.';
    try {
      await expectStatus(page, 'authenticated');
    } catch (error) {
      // Checked first, as a trip to the portal is the likelier cause. It means
      // `refresh()` didn't restore the stored session. The trip is also a page
      // load that imports the SDK afresh, so it hides whether the failed import
      // was retried. It can stop at the portal's sign-in form, short of
      // `authenticated`. Without this check, the failure would say only that the
      // provider didn't get there, not why or where to fix it.
      if (trips() > 0) throw new Error(wentToPortal);
      if (sdkChunks.requestedSinceUnblock() === 0) {
        // By project, not browser: the Next projects run in Chromium too.
        const project = testInfo.project.name;
        const notAPackageBug = 'This is not a package bug: the package imports again (src/sdkImportFailure.test.tsx).';
        const whatToDoNext = (culprit: 'browser' | 'build') =>
          `- What to do next: mark the scenario as an expected failure ${culprit === 'browser' ? 'in' : 'for'} the ` +
          `${culprit}, with test.fail(testInfo.project.name === '${project}') at the top of the scenario in ` +
          `e2e/portal.spec.ts. The check then passes and tells you if the ${culprit} starts retrying.`;
        if (project.startsWith('next-')) {
          throw new Error(
            [
              `refresh() did not load the SDK again: the ${project} build of the Next host app requested none of its ` +
                `chunks after the failed import. ${notAPackageBug}`,
              "- Who kept the failed chunk: the build's chunk loader or the browser. If Chromium loaded the SDK again " +
                "on the Vite build, the browser retries, so it's the chunk loader.",
              "- What it means: the build's users recover from a failed SDK download only by reloading the page. Add " +
                'the build to the README\'s "What the failed-import scenario covers".',
              whatToDoNext('build'),
            ].join('\n'),
          );
        }
        throw new Error(
          [
            `refresh() did not load the SDK again: ${browserName} ${browser.version()} requested none of its chunks ` +
              `after the failed import, on the Vite build. ${notAPackageBug}`,
            "- Who kept the failed import: the browser, likely because it doesn't ship whatwg/html#10327.",
            "- What it means: the browser's users recover from a failed SDK download only by reloading the page. Add " +
              'the browser to the README\'s "What the failed-import scenario covers".',
            whatToDoNext('browser'),
          ].join('\n'),
        );
      }
      throw error;
    }
    expect(trips(), wentToPortal).toBe(0);
    expect(
      pageLoads(),
      'The page reloaded during refresh(): sign-in completed only because the reload imported the SDK afresh. ' +
        'refresh() from `error` should sign in again in place: check `refresh` in src/ArcGISIdentityProvider.tsx.',
    ).toBe(0);
  },
);

test('a /logout route ends a persisted session (#30, #38)', async ({ page }) => {
  await signIn(page, { keepSignedIn: true });
  await expectStatus(page, 'authenticated');

  // `null` if none came: read only after the checks above, whose failures say more.
  const revoked: Promise<RevokeAnswer | null> = nextRevokeAnswer(page).catch(() => null);
  await page.goto('/logout');
  try {
    await expectStatus(page, 'signedOut');
  } catch {
    throw new Error(
      '/logout did not end the stored session. If signOut() threw, the page shows no status: check the guard in ' +
        `signOut() (src/actions.ts) and the route in e2e/host/main.tsx. ${await describePage(page)}`,
    );
  }
  expect(
    await signOutRan(page),
    "/logout reached `signedOut`, but not through its children's signOut(): check the route in e2e/host/main.tsx.",
  ).toBe(true);
  await expectNoStoredSession(page, 'on /logout');
  // The portal's answer to the SDK's revoke request. A success answer alone
  // doesn't prove it: the portal answers success even for a token it didn't
  // revoke. The sign-out button scenario shows that the portal then rejects
  // the tokens. They can't be tried here, since the tokens held in the page
  // don't survive the load of /logout.
  const answer = await revoked;
  if (!answer) {
    throw new Error(
      'signOut() on /logout sent no request to revoke the tokens: check that destroyCredentials() in signOut() ' +
        '(src/actions.ts) found a credential to destroy.',
    );
  }
  if (!answer.success && answer.text.includes(REVOKE_RATE_LIMITED)) {
    throw new Error(`The portal refused to revoke the tokens. ${REVOKE_RATE_LIMITED_ADVICE}`);
  }
  expect(
    answer.success,
    `The portal did not revoke the tokens. It answered: ${answer.text}. The SDK sends this request itself ` +
      '(OAuthCredential.destroy in @arcgis/core): check the portal and the OAuth app.',
  ).toBe(true);

  await expectSignInAtPortal(
    page,
    () => page.goto('/'),
    'After /logout, loading the app did not go to the portal to sign in, so a session was restored from storage: ' +
      'check what signOut() in src/actions.ts leaves there.',
  );
});

test('with signInPrompt="onRequest", sign-in waits for signIn(), and /logout while signed out stays in the app (#16)', async ({
  page,
}) => {
  const trips = countPortalTrips(page);
  await page.goto('/?signInPrompt=onRequest');
  await expectStatus(page, 'signInRequired');
  expect(
    trips(),
    'With signInPrompt="onRequest" and nothing stored, the provider went to the portal: check `restoreSession` in ' +
      'src/actions.ts.',
  ).toBe(0);

  await signIn(page, { start: () => page.getByRole('button', { name: 'Sign in' }).click() });
  try {
    await expectStatus(page, 'authenticated');
  } catch {
    // On the page the portal sends the browser back to, checkSignInStatus is
    // what finishes the sign-in: the `_oAuthLocationParams` branch of
    // `_doSignIn` in @arcgis/core identity/IdentityManagerBase.js.
    throw new Error(
      'Back from the portal, the provider did not finish signing in: has the SDK stopped finishing a redirect ' +
        'sign-in in checkSignInStatus? Check `restoreSession` in src/actions.ts. ' +
        (await describePage(page)),
    );
  }

  await page.goto('/logout');
  await expectStatus(page, 'signedOut');
  const tripsBeforeLogout = trips();
  await page.goto('/logout');
  try {
    await expectStatus(page, 'signInRequired');
  } catch {
    throw new Error(
      'With signInPrompt="onRequest", opening /logout while signed out did not land in `signInRequired`: check ' +
        `\`restoreSession\` in src/actions.ts. ${await describePage(page)}`,
    );
  }
  expect(
    trips(),
    'With signInPrompt="onRequest", opening /logout while signed out went to the portal: check `restoreSession` in ' +
      'src/actions.ts.',
  ).toBe(tripsBeforeLogout);
});

test('a Portal loads with the signed-in user, and keeps it after signOut() but queries without a token (#52)', async ({
  page,
}) => {
  await signIn(page);
  await expectStatus(page, 'authenticated');
  const isTestAccount = async () => (await portalUsername(page))?.toLowerCase() === env.username.toLowerCase();
  const query = `owner:"${env.username}"`;

  await loadPortal(page);
  expect(await isTestAccount(), "The loaded Portal's user is not the test account.").toBe(true);
  const signedIn = await queryPortal(page, query);
  expect(signedIn.report, 'queryItems() failed while signed in.').toHaveProperty('total');
  // Without this, a token the check can't see would pass for no token after sign-out.
  expect(
    signedIn.requests.map(({ withToken }) => withToken),
    'While signed in, queryItems() did not send exactly one request with a token the check can see: has the SDK ' +
      'moved it out of the URL and the body? Then update watchPortalQuery (e2e/portal.ts).',
  ).toEqual([true]);
  const userItemsSignedIn = await fetchUserItems(page);
  expect(userItemsSignedIn.report, 'user.fetchItems() failed while signed in.').toHaveProperty('total');

  const revoked: Promise<RevokeAnswer | null> = nextRevokeAnswer(page).catch(() => null);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expectStatus(page, 'signedOut');
  const answer = await revoked;
  if (answer?.text.includes(REVOKE_RATE_LIMITED)) {
    throw new Error(`The portal refused to revoke the tokens. ${REVOKE_RATE_LIMITED_ADVICE}`);
  }
  expect(answer?.success, `The portal did not revoke the tokens: ${answer?.text ?? 'no request seen'}.`).toBe(true);

  expect(
    await isTestAccount(),
    'After signOut(), the Portal no longer has its user: update the SDK fake (test/arcgis-fake/Portal.ts).',
  ).toBe(true);
  const signedOut = await queryPortal(page, query);
  expect(
    signedOut.requests.map(({ withToken }) => withToken),
    'After signOut(), queryItems() did not send exactly one request without a token: update the header of the SDK ' +
      'fake (test/arcgis-fake/Portal.ts).',
  ).toEqual([false]);
  // A portal that refuses anonymous searches has already sent the browser to
  // its sign-in page, which is what fetchItems() is here to show.
  const refused = signedOut.wentToSignIn ? signedOut : await fetchUserItems(page);
  expect(
    refused.wentToSignIn,
    'After signOut(), user.fetchItems() did not send the browser to the portal to sign in: update the header of the ' +
      `SDK fake (test/arcgis-fake/Portal.ts). ${JSON.stringify(refused)}`,
  ).toBe(true);
});
