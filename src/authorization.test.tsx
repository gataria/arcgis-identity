import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { arcgis } from '../test/arcgis-fake/index.js';
import { ArcGISIdentityProvider, type ArcGISIdentityFallbackState } from './index.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderGated(authorize: (token: string) => Promise<boolean>) {
  const seen: ArcGISIdentityFallbackState[] = [];
  render(
    <ArcGISIdentityProvider
      appId="app-123"
      authorize={authorize}
      fallback={(state) => {
        seen.push(state);
        return <p data-testid="fallback">{state.status}</p>;
      }}
    >
      <p>protected</p>
    </ArcGISIdentityProvider>,
  );
  return { lastState: () => seen.at(-1) };
}

describe('authorization gate', () => {
  it('holds children in "authorizing" until the policy passes', async () => {
    const decision = deferred<boolean>();
    const authorize = vi.fn(() => decision.promise);
    arcgis.hasStoredSession('token-1');

    renderGated(authorize);
    await arcgis.settle();

    expect(screen.getByTestId('fallback').textContent).toBe('authorizing');
    expect(screen.queryByText('protected')).toBeNull();
    expect(authorize).toHaveBeenCalledWith('token-1');

    decision.resolve(true);
    await arcgis.settle();

    expect(screen.getByText('protected')).toBeTruthy();
  });

  it('goes to "unauthorized", not "error", when the policy resolves false', async () => {
    arcgis.hasStoredSession('token-1');

    const { lastState } = renderGated(async () => false);
    await arcgis.settle();

    expect(lastState()).toEqual({ status: 'unauthorized' });
    expect(screen.queryByText('protected')).toBeNull();
  });

  it('goes to "error" with the error exposed when the policy throws', async () => {
    const failure = new Error('policy endpoint unreachable');
    arcgis.hasStoredSession('token-1');

    const { lastState } = renderGated(async () => {
      throw failure;
    });
    await arcgis.settle();

    expect(lastState()).toEqual({ status: 'error', error: failure });
    expect(screen.queryByText('protected')).toBeNull();
  });

  it('runs the policy once per authentication, not on token refreshes', async () => {
    const authorize = vi.fn(async () => true);
    arcgis.hasStoredSession('token-1');
    renderGated(authorize);
    await arcgis.settle();

    await arcgis.refreshTokenTo('token-2');
    await arcgis.refreshTokenTo('token-3');

    expect(authorize).toHaveBeenCalledTimes(1);
    expect(screen.getByText('protected')).toBeTruthy();
  });

  it('keeps the gate shut if the session ends while the policy is pending', async () => {
    const decision = deferred<boolean>();
    arcgis.hasStoredSession('token-1');
    const { lastState } = renderGated(() => decision.promise);
    await arcgis.settle();

    await arcgis.clearToken();
    decision.resolve(true);
    await arcgis.settle();

    expect(lastState()).toEqual({ status: 'signedOut' });
    expect(screen.queryByText('protected')).toBeNull();
  });
});
