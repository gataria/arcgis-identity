import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, type ArcGISIdentityStatus } from './index.js';

const fallback = ({ status }: { status: ArcGISIdentityStatus; error?: Error }) => (
  <p data-testid="fallback">{status}</p>
);

describe('ArcGISIdentityProvider', () => {
  it('renders the fallback in "connecting", not children, while no credential exists', async () => {
    render(
      <ArcGISIdentityProvider appId="app-123" fallback={fallback}>
        <p>protected</p>
      </ArcGISIdentityProvider>,
    );
    await arcgis.settle();

    expect(screen.getByTestId('fallback').textContent).toBe('connecting');
    expect(screen.queryByText('protected')).toBeNull();
  });
});
