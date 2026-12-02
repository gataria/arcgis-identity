import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { arcgis } from './arcgis-fake/index.js';

beforeEach(() => {
  arcgis.reset();
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});
