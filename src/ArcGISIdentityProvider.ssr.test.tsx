// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Like the real @arcgis/core under Node (it imports CSS and touches browser
// APIs), these modules crash if evaluated. The package must not evaluate them
// at import or during render, so its own client-only error is what surfaces.
// (vi.mock is hoisted, so each factory must be self-contained.)
vi.mock('@arcgis/core/identity/IdentityManager.js', () => {
  throw new Error('@arcgis/core was evaluated on the server');
});
vi.mock('@arcgis/core/identity/OAuthInfo.js', () => {
  throw new Error('@arcgis/core was evaluated on the server');
});
vi.mock('@arcgis/core/config.js', () => {
  throw new Error('@arcgis/core was evaluated on the server');
});

describe('ArcGISIdentityProvider without a window (server rendering)', () => {
  it('imports without evaluating the ArcGIS SDK', async () => {
    await expect(import('./index.js')).resolves.toBeDefined();
  });

  it('throws a clear client-only error', async () => {
    const { ArcGISIdentityProvider } = await import('./index.js');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      renderToString(
        <ArcGISIdentityProvider appId="app-123">
          <p>protected</p>
        </ArcGISIdentityProvider>,
      ),
    ).toThrow(/must be client-rendered/);
  });
});
