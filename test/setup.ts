import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { arcgis } from './arcgis-fake/index.js';

const inBrowser = typeof window !== 'undefined';

beforeEach(() => {
  arcgis.reset();
  if (inBrowser) {
    sessionStorage.clear();
    localStorage.clear();
  }
});

afterEach(() => {
  if (inBrowser) cleanup();
});
