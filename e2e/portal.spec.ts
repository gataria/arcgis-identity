// The real-portal check (#15): the package and the real SDK against a real
// portal, for the drift the SDK fake can't see. Run before every release: see
// README, "Real-portal check".
//
// The persistence scenarios (#28) check what Session Persistence copies from
// the SDK. Each failure message names where to fix it: the SDK fake
// (test/arcgis-fake/IdentityManager.ts), src/persistence.ts, or the README's
// release step 2 (the SDK internals to re-check).
import { expect, type Page, test } from '@playwright/test';
import { sessionRecord, spentSignInRecord } from '../test/arcgis-fake/IdentityManager.js';
import { env } from './env.js';
import { shapeOf } from './host/inspect.js';
import { countPortalTrips, describePage, expectStatus, setMinutesLeft, signIn, storedRecord } from './portal.js';

const persistencePrompt = (page: Page) => page.getByTestId('persistence-prompt');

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

test('signs in from no stored session and lands on `authenticated`', async ({ page }) => {
  await signIn(page);
  await expectStatus(page, 'authenticated');
  await expect(page.getByTestId('has-token')).toHaveText('yes');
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
