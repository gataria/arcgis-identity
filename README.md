# @gataria/arcgis-identity

Headless React provider and hooks for signing a browser user in to an ArcGIS Online or Enterprise portal.

> [!NOTE]
> This package started as an experiment in AI agent-assisted development with Claude. I am working in good faith to make this package workable for production environments, including by incorporating my own human review; however, I provide no warranty or guarantees here.

> [!WARNING]
> This package has only been tested with `@arcgis/core` 5.2, and with `react`/`react-dom` 19.3 and 18.3 (CI runs the test suite on both). Its peer dependency range also allows `@arcgis/core` 4.30+, because it uses only APIs those versions provide (the ArcGIS core identity APIs, not the ArcGIS web components). That combination is untested: use it at your own risk.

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

2. Optionally, preview what would be published (this uploads nothing):

   ```bash
   npm publish --dry-run
   ```

3. Bump the version. This commits the new version and tags it `vX.Y.Z`:

   ```bash
   npm version 0.1.0   # the first release; afterwards: npm version patch | minor | major
   ```

   While the version is `0.x`, a `minor` bump may contain breaking changes.
4. Publish:

   ```bash
   npm publish
   ```

   This runs the Biome lint and format check, typechecks, runs the tests and builds `dist/` first. Any failure stops the publish. The package goes to GitHub Packages (set by `publishConfig`), never to npmjs.org.
5. Push the version commit and its tag:

   ```bash
   git push --follow-tags
   ```

6. Check the release on the repository's **Packages** page on GitHub. A newly published package is **private**. Change its visibility and access under the package's settings.

If `npm publish` fails after step 3, fix the problem and run `npm publish` again without bumping the version. To abandon the release instead, delete the tag and the version commit before pushing anything:

```bash
git tag -d vX.Y.Z
git reset --hard HEAD~1
```
