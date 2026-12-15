import { expect, type Page } from '@playwright/test';
import { env, hostUrl } from './env.js';

const hostOrigin = new URL(hostUrl).origin;

/** Whether `url` is one of the portal's OAuth pages (sign-in, consent), off the host app. */
function atPortal(url: URL): boolean {
  return url.origin !== hostOrigin && url.pathname.includes('/oauth2/');
}

/**
 * Where the page is and what it shows, for failure messages. The query string
 * is dropped: on the host app it can hold the OAuth `code`.
 */
async function describePage(page: Page): Promise<string> {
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
 * portal's sign-in page, and waits to be sent back.
 */
export async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  try {
    await page.waitForURL(atPortal);
  } catch {
    throw new Error(`The host app did not send the browser to the portal's sign-in page. ${await describePage(page)}`);
  }
  // The sign-in page's element ids this helper relies on, as arcgis.com and an
  // ArcGIS Enterprise portal served them in December 2026. If a portal renames
  // one, update it here:
  // - `#user_username` and `#user_password`: the username and password fields;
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

/** Waits for the provider to show `status`; on failure, says where the page is instead. */
export async function expectStatus(page: Page, status: string): Promise<void> {
  try {
    await expect(page.getByTestId('status')).toHaveText(status);
  } catch {
    throw new Error(`The provider did not reach \`${status}\`. ${await describePage(page)}`);
  }
}
