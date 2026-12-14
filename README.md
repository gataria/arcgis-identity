# @gataria/arcgis-identity

Headless React provider and hooks for signing a browser user in to an ArcGIS Online or Enterprise portal.

> [!NOTE]
> This package started as an experiment in AI agent-assisted development with Claude. I am working in good faith to make this package workable for production environments, including by incorporating my own human review; however, I provide no warranty or guarantees here.

> [!WARNING]
> This package has only been tested with `@arcgis/core` 5.2, and with `react`/`react-dom` 19.3 and 18.3 (CI runs the test suite on both). Its peer dependency range also allows `@arcgis/core` 4.30+, because it uses only APIs those versions provide (the ArcGIS core identity APIs, not the ArcGIS web components). That combination is untested: use it at your own risk. One part has been checked: the SDK internals that Session Persistence relies on (see [Releasing a version](#releasing-a-version), step 2) are the same in `@arcgis/core` 4.30.0 as in 5.2.11.

<!-- TODO: overview and usage. -->

## Installing

The package is published privately to GitHub Packages, so installing it needs a GitHub token.

1. Create a **personal access token (classic)** with the `read:packages` scope. GitHub Packages does not accept fine-grained tokens. Your account also needs read access to the package.
2. Authenticate npm against the registry once per machine:

   ```bash
   npm login --scope=@gataria --auth-type=legacy --registry=https://npm.pkg.github.com
   ```

   Use your GitHub username, and the token as the password. Or add this line to your user-level `~/.npmrc`:

   ```ini
   //npm.pkg.github.com/:_authToken=YOUR_TOKEN
   ```

   Keep the token out of your project's repository.
3. Tell the consuming project where `@gataria` packages live, by adding this `.npmrc` next to its `package.json` (safe to commit):

   ```ini
   @gataria:registry=https://npm.pkg.github.com
   ```

4. Install the package and its peer dependencies:

   ```bash
   npm install @gataria/arcgis-identity
   npm install @arcgis/core react react-dom   # if not already installed
   ```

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

## Publishing

Releases are published by hand from a maintainer's machine.

### One-time setup

1. Create a **personal access token (classic)** with the `write:packages` scope (which includes `read:packages`). Your account needs permission to publish packages in the `gataria` organization.
2. Authenticate npm with that token, as in step 2 of [Installing](#installing).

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
   - the rule for whether a stored record holds a session: `holdsSession` in `src/persistence.ts` follows `OAuthCredential.isValid`, except that it does not require the token to outlast `OAuthInfo.minTimeUntilExpiration`;
   - the record shape that `OAuthCredential.save()` writes: if it changed, update the SDK fake's `SessionRecord` to match.

   None of these is public API, so if the SDK changes any of them, persistence breaks with no error, and the tests won't catch it, because the fake copies today's key and record shape.

   If the peer range's floor changed, check the new floor too, and update the warning at the top of this README.
3. Optionally, preview what would be published (this uploads nothing):

   ```bash
   npm publish --dry-run
   ```

4. Bump the version. This commits the new version and tags it `vX.Y.Z`:

   ```bash
   npm version 0.1.0   # the first release; afterwards: npm version patch | minor | major
   ```

   While the version is `0.x`, a `minor` bump may contain breaking changes.
5. Publish:

   ```bash
   npm publish
   ```

   This runs the Biome lint and format check, typechecks, runs the tests and builds `dist/` first. Any failure stops the publish. The package goes to GitHub Packages (set by `publishConfig`), never to npmjs.org.
6. Push the version commit and its tag:

   ```bash
   git push --follow-tags
   ```

7. Check the release on the repository's **Packages** page on GitHub. A newly published package is **private**. Change its visibility and access under the package's settings.

If `npm publish` fails after step 4, fix the problem and run `npm publish` again without bumping the version. To abandon the release instead, delete the tag and the version commit before pushing anything:

```bash
git tag -d vX.Y.Z
git reset --hard HEAD~1
```
