# ArcGIS Identity

The vocabulary for authenticating a browser user against an ArcGIS Online/Enterprise portal and exposing the resulting session to a client-side React app. This is the domain of the reusable identity module being extracted from this project.

## Language

**Authentication**:
Establishing that a user has signed in to the ArcGIS portal, evidenced by a valid token. The identity module owns this.
_Avoid_: login (as a noun for the result), auth (ambiguous between this and authorization)

**Authorization**:
Deciding whether an already-authenticated user is permitted to use a particular app, by an app-defined policy (e.g. membership in a portal group). The host app owns the policy; the module owns only the gate that enforces it.
_Avoid_: access check, permissions check

**Authorization Gate**:
The module mechanism that withholds rendering of a provider's `children` until both authentication and (if the host supplies a policy) authorization have succeeded. The gate is in the module; the policy it runs is supplied by the host.
_Avoid_: guard, auth wall

**Token**:
The ArcGIS access token string obtained for a portal resource, used by ArcGIS components and other client code to reach secured servers. Subject to refresh and to `token-change` events.
_Avoid_: access key, credential (a Credential holds a token but is not the token)

**Credential**:
The ArcGIS Maps SDK object (from `IdentityManager.getCredential`) that holds a token for a resource and can refresh it. Distinct from the Token it carries.

**Interactive Sign-in**:
Sending the user to the portal's sign-in page (by redirect or in a popup) to sign in, as opposed to restoring a stored session. The provider starts it on its own unless `signInPrompt` is `onRequest`; then only `signIn()` starts it.
_Avoid_: login prompt

**Portal**:
The ArcGIS Online or Enterprise server the user authenticates against, identified by a portal URL. Secured resources are reached through its `/sharing` endpoint.
_Avoid_: server, host

**Identity Provider**:
The organization's own sign-in service that a portal can hand sign-in to (through SAML or OpenID Connect), so users sign in with their organization's account. It keeps its own sign-in session, outside the portal and the module: Sign-out doesn't end it.
_Avoid_: IdP (in public docs), SSO provider

**SSO Account**:
A portal account that signs in through an Identity Provider, rather than with a username and password at the portal.
_Avoid_: enterprise login, SAML user

**ArcGIS Login**:
Esri's name for a portal account with a username and password kept by the portal itself, as opposed to an SSO Account. A noun for the kind of account, not for the result of Authentication.

**Session Persistence**:
Whether a signed-in session survives a browser tab closing. A persisted session lives in `localStorage`; a non-persisted one lives in `sessionStorage` and ends with the tab. The user chooses via the persistence prompt.
_Avoid_: remember me, stay signed in (UI copy, not the concept)

**Sign-out**:
Ending this app's session: the module asks the portal to revoke the app's tokens and deletes the session it stored in the browser. It ends nothing beyond this app: not the portal's own sign-in session, nor an Identity Provider's.
_Avoid_: logout (except in a route name like `/logout`), log off

**IdentityManager**:
The ArcGIS Maps SDK singleton that manages credentials for the whole page. The module wraps it; it is not the module. Do not name the module's own provider after it.
