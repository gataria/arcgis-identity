# Authorization gate in the module, authorization policy in the host

The module gates rendering of its `children` on both authentication and an optional host-supplied authorization check (`authorize(token) => Promise<boolean>`). The gate mechanism lives in the module; the policy it runs — e.g. ArcGIS portal-group membership via the host's own API — lives in the host.

We considered keeping authorization entirely in the host as an event to react to, but chose module-enforced gating so that no app can accidentally render protected children before its own access check passes. Authentication (did they sign in?) and authorization (are they allowed in this app?) stay distinct concepts; see `GLOSSARY.md`.
