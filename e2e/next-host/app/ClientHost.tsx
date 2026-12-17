'use client';
// The Next host app's client-only boundary, drawn as ADR-0003 tells host apps
// to: Host.tsx loads in the browser only. It calls `dynamic.default` because,
// under NodeNext, TypeScript types next/dynamic's default import as the whole
// CommonJS module. That module's `default` is the same function
// (next/dist/shared/lib/dynamic.js copies it there), so this runs as
// `dynamic(…)` would.
import dynamic from 'next/dynamic.js';

export const ClientHost = dynamic.default(() => import('./Host.js'), { ssr: false });
