// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ArcGISIdentityProvider } from './index.js';

describe('ArcGISIdentityProvider without a window (server rendering)', () => {
  it('throws a clear client-only error', () => {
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
