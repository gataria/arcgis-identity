# The identity module is client-only (no SSR)

The ArcGIS Maps SDK `IdentityManager` accesses browser-only APIs (e.g. `window`) internally, so the module cannot run during server-side rendering. All IdentityManager and browser access is confined to `useEffect` (never module top-level or render), a dev-time guard throws a clear error if the provider renders without a `window`, and the host app is responsible for the client-only boundary. In Next.js, that boundary is `dynamic(() => import(…), { ssr: false })`, called from a `'use client'` module: Next refuses `ssr: false` in a Server Component. `'use client'` alone isn't enough, because Next still renders client components on the server.

We do not depend on Next's `client-only` package, since the module must stay framework-agnostic; the browser requirement is a hard constraint from the ArcGIS SDK, not a choice, and is recorded here so no one later tries to add SSR support.
