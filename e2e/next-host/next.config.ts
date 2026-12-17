import type { NextConfig } from 'next';

// The Next host app imports the package from ../../src and the shared tree from
// ../host. Both are outside this folder, and they use the `.js` specifiers
// NodeNext requires. `externalDir` lets webpack compile those files, and
// `extensionAlias` lets webpack resolve `./x.js` to `x.ts` or `x.tsx`.
// Turbopack ignores `extensionAlias` (its build lists the setting as
// unsupported). It resolves `.js` to `.ts` itself because tsconfig.json sets
// `moduleResolution: NodeNext`: with `bundler` it fails.
const config: NextConfig = {
  // Set per build by e2e/playwright.config.ts: .next-turbopack or .next-webpack.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  experimental: {
    externalDir: true,
    extensionAlias: { '.js': ['.ts', '.tsx', '.js'] },
  },
};

export default config;
