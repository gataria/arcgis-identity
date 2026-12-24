# arcgis-identity

Headless React provider and hooks for signing a browser user in to an ArcGIS Online or Enterprise portal.

This package uses the ArcGIS Maps SDK for JavaScript to sign users in and out; it uses the SDK's `IdentityManager` methods, and it's designed to be drag-and-droppable into ArcGIS React apps without hassle or modifications of the SDK.

This package also provides the following features beyond the original capabilities of the SDK:

- Session persistence for ArcGIS _and_ SSO accounts, saved in `localStorage` like the SDK does
- Access to and management of the ArcGIS session held by the IdentityManager through React hooks
- A loaded `Portal` with the signed-in user, for components like an avatar or a profile card
- Optional extra authorization checks beyond sign-in to ArcGIS portal
- Optional app gating behind a "sign in" prompt

## Notices

> [!NOTE]
> This package is not affiliated with or endorsed by Esri.

> [!NOTE]
> This package started as an experiment in AI agent-assisted development with Claude. I've worked in good faith to make this package suitable for use in organizations using ArcGIS, including by incorporating my own human review; however, I provide no warranty or guarantees here. Implement this into your own projects at your own risk.

> [!CAUTION]
> This provider boundary doesn't stop unauthorized users from reading your app's JS bundle—it just stops them from interacting with the app when it's simply navigated to. This is useful for gating these apps against benign unauthorized access, but more robust security should be put in place to ensure that these apps, and the data they access, are only accessible by authorized users.

> [!WARNING]
> This package has only been tested with `@arcgis/core` 5.2, and with `react`/`react-dom` 19.3 and 18.3 (CI runs the test suite on both). Its peer dependency range also allows `@arcgis/core` 4.30+, because it uses only APIs those versions provide (the ArcGIS core identity APIs, not the ArcGIS web components). That combination is untested: use it at your own risk. One part has been checked: the SDK internals that Session Persistence relies on (see [Releasing a version](#releasing-a-version), step 2) are the same in `@arcgis/core` 4.30.0 as in 5.2.11.

## Usage

### Provider

A basic way to set up the provider is as follows:

At the root of your app, (e.g., in a [Custom App with Next.js's Pages router](https://nextjs.org/docs/pages/building-your-application/routing/custom-app), or in the root `App` component in a Vite app), wrap your app in the `ArcGISIdentityProvider`, filling in the app ID with the client ID from your [OAuth 2.0 with user authentication credentials](https://developers.arcgis.com/documentation/security-and-authentication/user-authentication/oauth-credentials-user/online/) on your ArcGIS portal.

- If your organization uses ArcGIS Enterprise instead of ArcGIS Online, use the [portal URL with its web adapter](https://developers.arcgis.com/javascript/latest/arcgis-organization-portals/#connect-to-arcgis-enterprise-portal) for the `portalUrl` prop.
- Make sure your app's URL is set on the [redirect URLs](https://developers.arcgis.com/documentation/security-and-authentication/user-authentication/oauth-credentials-user/online/#redirect-urls) section of your app's OAuth 2.0 credentials item on the ArcGIS portal.
- If your framework uses server-side rendering, make sure that this provider does not use it (e.g. by using [`next/dynamic` in Next.js](https://nextjs.org/docs/pages/guides/lazy-loading#with-no-ssr)). The ArcGIS IdentityManager uses APIs that are only available on the browser, so this provider will throw an error if it renders on the server.

```tsx
import { ArcGISIdentityProvider } from 'arcgis-identity';

// portalUrl defaults to https://www.arcgis.com if not given
<ArcGISIdentityProvider appId="YOUR_CLIENT_ID" portalUrl="https://your-portal.example.com/portal">
  <App />
</ArcGISIdentityProvider>;
```

This provider protects `children` of the `ArcGISIdentityProvider` from being rendered before the user is signed in.

Different fallbacks can also be rendered in place of the provider's `children`; these can be set by passing a function returning a React component into the `fallback` prop:

```tsx
<ArcGISIdentityProvider
   fallback={({ status, error }) => {
      if (status === 'connecting')
         /* The SDK's busy fetching a credential from storage (if any), redirecting the user to the portal sign-in page, or loading the portal's information once they're signed in - render a message like "Signing in..." here. */
         return <ConnectingModal />;
      if (status === 'authorizing')
         /* We're running the function passed in as the `authorize` prop to this component - the user might not care about this distinction, so consider combining the `connecting` and `authorizing` cases together. */
         return <ConnectingModal />;
      if (status === 'unauthorized')
         /* The user's not authorized to access this app - render a message like "You don't have access to this app." */
         return <UnauthorizedModal />;
      if (status === 'signedOut')
         /* The user's been signed out of this app or their session's ended - render a message like "You have been signed out." */
         return <SignedOutModal />;
      if (status === 'signInRequired')
         /* Shown when a user's not signed in yet, and the signInPrompt prop is set to "onRequest". Provide a component that, within it, triggers the signIn() function returned by the useArcgisIdentity hook to proceed with the sign-in process. */
         return <SignInPromptModal />;
      if (status === 'error')
         /* Shown when we fail to get a valid credential, or the SDK itself or the portal's information fails to load, or the authorize function throws. Provide a component that, within it, triggers the refresh() function returned by the useArcgisIdentity hook to retry the sign-in process (and the SDK import, in case that failed). Optionally, you can also display or log the error here with the "error" property passed into this fallback function. */
         return <ErrorModal />;
      /* 'authenticated' is also a valid status, but there isn't a valid fallback for it, since children are rendered when we reach it. */
   }}
   /* other props... */
>
```

The provider's `children` can additionally be protected behind an asynchronous function, passed in through the `authorize` prop, which allows for custom logic to be executed after the user's signed in, but before the app's shown to the user. Group checks and other authorization logic can be implemented here to further restrict the app's visibility, and the provided `token` parameter can be used to make these checks and ensure that only certain users can interact with the app:

```tsx
// The 'authorizing' fallback will render while this is resolving.
<ArcGISIdentityProvider
   authorize={async (token) => {
      try {
         const response = await fetch(`/api/groups/123/userInGroup?token=${token}`);
         if (response.ok) return true;
         else if (response.status === 403) return false;
         else throw "Invalid response from API";
      } catch (error) {
         throw new Error("Something went wrong while checking if the user is a member of the group for this app.", { cause: error });
      }
   }}
>
```

This provider also allows for rendering a sign-in prompt for users—useful when you want users to choose when to sign in, instead of being sent to the portal's sign-in page as soon as the app loads:

```tsx
// SignInPromptModal.tsx
import { useArcgisIdentity } from 'arcgis-identity';

export default function SignInPromptModal() {
   const { signIn } = useArcgisIdentity();

   return (
      <Modal>
         <Modal.Message>
            With power comes great responsibility—use this app with caution!
         </Modal.Message>
         <Modal.Action onClick={signIn}>Sign in</Modal.Action>
      </Modal>
   );
}

// App.tsx
<ArcGISIdentityProvider
   signInPrompt="onRequest"
   fallback={({ status }) => {
      /* ... */
      if (status === 'signInRequired')
         return <SignInPromptModal />
      /* ... */
   }}
>
```

Lastly, for more control over the authentication process performed by this provider, the `oauthOptions` prop may be used to modify the parameters used by the [OAuthInfo](https://developers.arcgis.com/javascript/latest/references/core/identity/OAuthInfo/) class used by this provider.

### Hooks

The provider's children and its fallbacks can make use of the `useArcgisIdentity`, `useArcgisToken`, and `useArcgisTokenValue` hooks to manage the user's session and use their token for authenticated actions. The `useArcgisPortal` hook works in the provider's children only.

#### useArcgisIdentity

`useArcgisIdentity` returns an object with a number of functions and properties pertaining to the user's session.

- `status`: what state the session is in—`connecting`, `authorizing`, `authenticated`, `unauthorized`, `signedOut`, `signInRequired` or `error`.
- `error`: what the sign-in process, loading the portal's information, or the `authorize` function threw to cause an `error` status.
- `signOut()`: signs the user out of this app and drops any persisted session. Usable from children. See [the signing out section](#signing-out) for more detail on using this function; it's got some limitations to be aware of.
- `refresh(resourceUrl?)`: refreshes the token for the portal (or the given `resourceUrl`) and resolves to it. In `signedOut`, `signInRequired`, `error` or `unauthorized` fallback components, it signs in again instead, re-running `authorize`, and resolves to `null`. With `signInPrompt="onRequest"`, that sign-in doesn't open the portal's sign-in page: if no session is stored, it lands in `signInRequired` again.
- `signIn()`: opens the portal's sign-in page or uses a stored session if there is one. This function only does anything under the `signInRequired`, `signedOut`, and `error` statuses' fallback components.
- `persistencePromptPending`, `persist()`, and `dismissPersistencePrompt()`: a state variable and functions used to control whether a user's session is persisted. When `persistencePromptPending` is true, the app should render a prompt and ask the user whether they want to stay signed in; running `persist()` keeps the session, whereas `dismissPersistencePrompt()` keeps the session temporary/tab-only.

#### useArcgisToken (and useArcgisTokenValue)

`useArcgisToken()` returns a ref to the OAuth access token, with the token accessible through the ref's `current` property. This design allows for components using a token to avoid rerendering whenever the token refreshes. If a component must rerender when the token refreshes, the `useArcgisTokenValue()` hook may be used instead; it returns the token as a string (or null when there's no token, e.g. before sign-in or after sign-out) instead of returning an object pointing to the token.

Inside the provider's `children`, reading the token never throws while you're still mounted, including in your cleanup. "Never throws" doesn't mean "always usable":

- **A cleanup that runs because `children` unmount on sign-out reads the token the session ended with.** It may already be revoked, so a request sent with it can fail.
- **A read that outlives sign-out (after an `await`, in a timer) throws instead.** Read the token where you use it, not into a variable before an `await`: a captured value doesn't throw, it sends the old token. Cancel in-flight work in your effect cleanup, e.g. with an `AbortController`:

<!-- Keep in sync with the @example of useArcgisToken() in src/hooks.ts. -->

```tsx
function FeatureCount({ layerUrl }: { layerUrl: string }) {
  const tokenRef = useArcgisToken();
  const [count, setCount] = useState<number>();

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${layerUrl}/query?f=json&where=1=1&returnCountOnly=true&token=${tokenRef.current}`, {
      signal: controller.signal,
    })
      .then((response) => response.json())
      .then((body) => {
        // ArcGIS REST reports errors (e.g. a revoked token) with HTTP 200.
        if (body.error) throw new Error(body.error.message);
        setCount(body.count);
      })
      .catch((error) => {
        if (!controller.signal.aborted) console.error(error);
      });
    return () => controller.abort(); // stop work that would outlive sign-out
  }, [layerUrl, tokenRef]);

  return <p>{count ?? '…'} features</p>;
}
```

#### useArcgisPortal

`useArcgisPortal()` returns the SDK's [`Portal`](https://developers.arcgis.com/javascript/latest/references/core/portal/Portal/) for your `portalUrl`, already loaded, with the signed-in user in its `user` property. Use it to show who's signed in, or to query the portal's items:

<!-- Keep in sync with the @example of useArcgisPortal() in src/hooks.ts. -->

```tsx
import { useArcgisPortal } from 'arcgis-identity';

function Avatar() {
  const { user } = useArcgisPortal();
  if (!user) return null; // for TypeScript: the SDK types `user` as nullable
  return <img src={user.thumbnailUrl ?? '/default-avatar.png'} alt={user.fullName ?? ''} />;
}
```

- **It only works in the provider's `children`.** In a `fallback` component it throws, since there's no loaded `Portal` there.
- **It's loaded once per sign-in.** Token refreshes keep the same `Portal`, and a change to the user's profile shows at their next sign-in.
- **Don't use it after sign-out.** A `Portal` you kept still has the old user, but its queries go out without a token, and if the portal refuses one, the SDK can send the user to the portal's sign-in page. Cancel work that uses it in your effect cleanup, e.g. by passing an `AbortController`'s `signal` to `queryItems()`.
- **`user.thumbnailUrl` has the access token in it.** Don't log, store or share that URL.

### Signing out

`signOut()` signs the user out of this app, and nothing beyond it. It asks the portal to revoke the app's tokens, and deletes the session the app stored in the browser. It doesn't ask the portal or the user's identity provider to end their own sign-in sessions.

What the user saw at their next sign-in, checked by hand in December 2026 (#34):

- With an ArcGIS login (username and password), on ArcGIS Online and ArcGIS Enterprise: the portal showed its sign-in form again, whether or not the user had ticked "Keep me signed in".
- With an SSO account, tried on ArcGIS Enterprise only: the portal showed its sign-in form too, but choosing the identity provider there signed the user straight in, without asking for a password. That's common with SSO: one sign-in at the identity provider usually covers every app that uses it.

#### A `/logout` route

`signOut()` can end a session only once the SDK has restored it. So a `/logout` route mounts the provider, and calls `signOut()` from its `children`, which render only once that has happened:

```tsx
function SignOut() {
  useEffect(() => {
    signOut();
  }, []);
  return null;
}

<ArcGISIdentityProvider
  appId="..."
  signInPrompt={isLogoutRoute ? 'onRequest' : 'immediate'}
  authorize={isLogoutRoute ? undefined : authorize}
  fallback={Fallback}
>
  {isLogoutRoute ? <SignOut /> : <App />}
</ArcGISIdentityProvider>;
```

Give it `signInPrompt="onRequest"`, even if the rest of the app keeps the default, `"immediate"`. Then the route works whether or not the user is signed in:

- **A stored session** is restored, and `children` sign the user out: the provider lands in `signedOut`.
- **No stored session** (e.g. they had already signed out, or their session expired): the provider lands in `signInRequired`, and the route shows its own page.

Either way, the user is signed out and still in your app, so you can send them on to its root to sign in again (see the last point below). With `"immediate"`, the second case would send them straight to the portal's sign-in page instead, the opposite of what they asked for. With an SSO Account, choosing their Identity Provider there can sign them straight back in, without a password.

Give it no `authorize` either. `children` render only once `authorize` passes, so a user it turns away would never be signed out. The provider reads both props each time it signs in, so they can depend on the route.

On that route:

- **Leave once `fallback` shows `signedOut` or `signInRequired`.**
- **On `error`, offer `refresh()`** (e.g. a "Try again" button): the SDK failed to load, or the stored session couldn't be restored (e.g. on a bad network). `refresh()` tries again. A stored session is restored, and `children` sign the user out; with none, the provider lands in `signInRequired`.
- **Keep the app's content out of the route.** It only signs the user out. Its `children` render, with a live token, for the moment before they call `signOut()`, so render nothing sensitive there.
- **Don't call `signIn()` there.** After sign-in, the portal sends the browser back to the page sign-in started from. Here that's `/logout`, which signs the user out again as it loads. Link to the app's root instead, with a full page load (a plain `<a href="/">`, not your router's link), where it signs in as usual. The provider reads `signInPrompt` only when it signs in, and a navigation within the page doesn't sign in again, so the provider would stay in `signedOut` or `signInRequired`.

## Installing

```bash
npm install arcgis-identity @arcgis/core react react-dom
```

`@arcgis/core` (4.30 or later), `react` and `react-dom` (18 or 19) are peer dependencies. Your app installs them, and the package uses your app's copies. Leave out any your app already has.

## Developing

```bash
npm ci
npm run check       # Biome: lint and format check (npm run format fixes formatting)
npm run typecheck   # tsc, no output
npm test            # Vitest, once (npm run test:watch to re-run on change)
```

The tests run against a fake of the ArcGIS SDK in `test/arcgis-fake/`, never a real portal.

### Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`:

- **Check, typecheck, test (React 19):** `npm run check`, `npm run typecheck` and `npm test`, as separate steps.
- **Test (React 18):** `npm test` with `react` and `react-dom` 18 installed in place of the 19 in the dev dependencies. It skips typecheck because the React types stay on 19.

`prepublishOnly` in `package.json` runs the same three checks before a release (see [Publishing](#publishing)). **Keep the two in sync:** a check added to, removed from or changed in one belongs in the other. They are kept as separate CI steps, not one script both call, so that a failure shows which check failed in its own log.

### Real-portal check

The unit tests never touch a real portal. The real-portal check does: Playwright builds small host apps, a Vite one (`e2e/host/`) and a Next.js one (`e2e/next-host/`, built once with Turbopack and once with webpack), and opens them in Chromium (one scenario also in Firefox and WebKit; see below), where a test account signs in at the portal's own sign-in page. It runs on a maintainer's machine before each release (see [Releasing a version](#releasing-a-version)), not in CI. It checks:

- that each host app loads the SDK and sends the browser to the portal's sign-in page;
- that signing in lands on `authenticated`;
- that the SDK still stores sessions the way Session Persistence expects (#28): where and in what shape it saves a session record, which stored records it restores, and the record "Keep me signed in" leaves behind;
- that a session kept with `persist()` survives a reload, and that `useArcgisPortal()` has the signed-in user both before and after it (#53);
- that `signOut()` ends a session kept with "Keep me signed in", from a sign-out button and on a `/logout` route, leaving no session in storage, and that while the provider is `connecting` it throws and leaves the session to be restored (#29, #38). After the button, the check also confirms that the portal rejects the old refresh and access tokens;
- that when the SDK's chunks fail to download, so the provider lands on `error`, `refresh()` loads them again and restores the stored session without a reload (#31, #40);
- that with `signInPrompt="onRequest"`, the app waits for `signIn()` before it goes to the portal, the page the portal sends the browser back to finishes signing in, and a `/logout` route opened while signed out stays in the app (#16);
- that a `Portal` loaded after sign-in has the signed-in user, and what it does after sign-out (#52).

**What the failed-import scenario covers.** Whether a failed SDK download is tried again is up to the bundler and the browser, not the package. The check covers three builds: Vite's, whose production build uses native `import()`, and the Next.js host app's, built with Turbopack and with webpack. The Vite build runs in three browsers: Chromium, Firefox and WebKit, at the versions Playwright installs (Chromium 160, Firefox 162 and WebKit 27.2 in December 2026). Native `import()` retries a failed download only in browsers that ship whatwg/html#10327; older browsers keep the failure until the page reloads. The Next builds run in Chromium alone, to keep revoke requests down. Of the scenarios that sign in, only this one runs more than once, because it is the only one whose outcome depends on how the browser or the bundler loads modules. The other sign-in scenarios run once, in Chromium on the Vite build: each extra run signs the test account in and out again, and the portal limits how often tokens can be revoked (below).

Each scenario that ends signed in to the host app signs the test account out. The expiry-margin scenario can't: it makes a stored record look about to expire, and the refresh token in it stays live on the test account until it really expires. The SDK asks the portal for two weeks, and a portal can set a shorter limit. This only happens because of the test: in real use, the SDK skips a stored record only when its refresh token is already expired or expires within the margin (30 minutes by default), so a token left behind this way expires soon after. The comment on that scenario in `e2e/portal.spec.ts` explains why.

**The portal limits how often tokens can be revoked.** Each sign-out asks the portal to revoke the session's tokens. An ArcGIS Enterprise portal has refused them after too many in a short time ("Too many revoke token attempts", `GWM_0020`). In December 2026 it accepted a run of around 12 requests and refused the last of a run of around 14, both counted from the scenarios. The revokeToken reference documents neither the limit nor its window. So the check runs in two parts: `npm run test:portal` sends around 12 requests, and `npm run test:portal:loaders` sends 4. When the portal refuses one, the check fails with a message that says so, from the scenario or from its clean-up. It isn't a package bug, but a refused clean-up leaves a live refresh token on the test account until it expires. Wait before running the check again, and don't run its two parts back to back.

One-time setup:

1. **A test account** on the portal with an ArcGIS login (username and password). Automation can't get past MFA or an SSO sign-in, so the account must use neither. Make it a dedicated account with access to nothing that matters: the check types its password into the portal's sign-in page, and a failed run can leave the password in `e2e/test-results/` (see below).
2. **An OAuth app** (OAuth 2.0 credentials for user authentication) on the same portal, with one redirect URL per host app: `http://localhost:5173` (Vite), `http://localhost:5174` (Next.js, Turbopack build) and `http://localhost:5175` (Next.js, webpack build).
3. **The settings file:** copy `e2e/.env.example` to `e2e/.env` (gitignored) and fill in the portal URL, the app's client id and the test account. Variables already set in the environment override the file.
4. **The browsers:** `npx playwright install --with-deps chromium firefox webkit`. On Linux, `--with-deps` installs system libraries and needs `sudo`.

Then run it, in two parts. Ports 5173, 5174 and 5175 must be free.

```bash
npm run test:portal          # Chromium, on the Vite build
npm run test:portal:loaders  # the failed-import scenario in Firefox and WebKit, and on the Next builds
```

Leave a while between the two: together they send more revoke requests than the portal has accepted in a short time (below).

Where it can, a failure says what went wrong:

- a missing setting;
- a portal error page, most often a wrong client id or a redirect URL the app doesn't have registered;
- a sign-in that didn't return to the host app, which points to MFA, SSO or a changed sign-in form.

**Test results stay on your machine.** A failed run writes a screenshot and an `error-context.md` to `e2e/test-results/`. The error context can list the portal page's form fields with their values, including the test account's password in plain text (e.g. if a run fails after the password is typed, while the sign-in form is still on screen). The folder is gitignored and is never published. Don't attach it to an issue or share it, and delete it when you're done.

## Publishing

Releases are published by hand from a maintainer's machine.

### One-time setup

1. **An npm account with two-factor authentication turned on.** npm requires it to publish.
2. **Log in:**

   ```bash
   npm login
   ```

   It opens npm's sign-in page in your browser. Don't create an access token: releases are published by hand, and `npm publish` asks for your second factor each time. If `npm publish` later says you aren't logged in, run `npm login` again.

### Releasing a version

1. Start from an up-to-date, clean `main`:

   ```bash
   git switch main
   git pull
   git status          # must show nothing to commit
   npm ci
   ```

2. If `@arcgis/core` changed since the last release (the dev dependency or the peer range), re-check the SDK internals that Session Persistence relies on, against `identity/OAuthCredential.js` in the new version of the SDK (all three are near the top of the minified file):
   - the storage key `esriJSAPIOAuth`: `STORAGE_KEY` in both `src/persistence.ts` and the SDK fake, `test/arcgis-fake/IdentityManager.ts`;
   - the rule for whether a stored record holds a session: `holdsSession` in `src/persistence.ts` follows `OAuthCredential.isValid`, including its `OAuthInfo.minTimeUntilExpiration` margin;
   - the record shape that `OAuthCredential.save()` writes: if it changed, update the SDK fake's `SessionRecord` to match.

   None of these is public API, so if the SDK changes any of them, persistence breaks with no error. The unit tests won't catch it, because the fake copies today's key and record shape; the real-portal check (step 3) will, but only on the portal it runs against.

   If the peer range's floor changed, check the new floor too, and update the warning at the top of this README.
3. Run the [real-portal check](#real-portal-check) and make sure it passes:

   ```bash
   npm run test:portal
   npm run test:portal:loaders
   ```

   with a while between them (see [Real-portal check](#real-portal-check)).

   It is the only step that runs the package against a real portal and the real SDK. If it fails while the unit tests pass, suspect your setup first, then drift between the SDK and its fake (step 2).
4. Optionally, preview what would be published (this uploads nothing):

   ```bash
   npm publish --dry-run
   ```

5. Bump the version. This commits the new version and tags it `vX.Y.Z`:

   ```bash
   npm version minor   # 0.2.0, the first release on npm; afterwards: npm version patch | minor | major
   ```

   While the version is `0.x`, a `minor` bump may contain breaking changes.
6. Publish:

   ```bash
   npm publish
   ```

   This runs the Biome lint and format check, typechecks, runs the tests and builds `dist/` first. Any failure stops the publish. The package goes to npmjs.org as a public package (set by `publishConfig`). npm asks for your second factor before it uploads.
7. Push the version commit and its tag:

   ```bash
   git push --follow-tags
   ```

8. Check the release on the package's page, https://www.npmjs.com/package/arcgis-identity. It should show the new version, the README and the licence.

If `npm publish` fails after step 5, fix the problem and run `npm publish` again without bumping the version. To abandon the release instead, delete the tag and the version commit before pushing anything:

```bash
git tag -d vX.Y.Z
git reset --hard HEAD~1
```
