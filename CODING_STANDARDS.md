# Coding standards

Rules for changes to this package, and what `/code-review` checks a change against. Biome enforces formatting, linting and the React-19-only import ban; these are the judgement calls it can't make. Each comes from a defect or a gap found in review.

## 1. After every `await` on the SDK, re-check ownership and the SDK state you rely on

When the provider resumes after awaiting the SDK (`getCredential`, `refreshToken`, the SDK's dynamic import, …), the world may have moved on. Re-check both:

- **ownership**: the effect run that started the work still owns the session (it hasn't been cleaned up or superseded);
- **the SDK state the next step relies on**: e.g. the credential still holds a token, and hasn't been destroyed by `destroyCredentials()` meanwhile.

Checking only one is not enough.

_Why:_ #10 — `signOut()` called while the provider was `connecting` was lost. The sign-out queued its `destroy` behind the SDK import, so it destroyed the credential after the provider had acquired it but before the provider attached its `destroy` listener. After the `await`, the provider re-checked that it still owned the session but not that the credential still held a token, so it stored the destroyed credential's empty token and moved to `authenticated`.

## 2. Model the SDK behaviour a change relies on in the SDK fake

`test/arcgis-fake/` is the only faked dependency, and tests are only as good as its likeness to the real SDK. A change that relies on some SDK behaviour:

- models that behaviour in the fake, shaped as the SDK does it (e.g. the records it writes, in the order it writes them);
- cites the SDK source it was read from (module and function, in `@arcgis/core`) in a comment beside the model;
- lists the behaviour in the fake's header comment (`test/arcgis-fake/IdentityManager.ts`), which says everything the fake models.

_Why:_ #8 — after a "Keep me signed in" sign-in, the real SDK leaves an empty record in `sessionStorage` beside the real one in `localStorage`. The fake didn't write that leftover, so every test passed while the provider showed the persistence prompt, and `persist()` broke the session.

## 3. A number without a measured basis says where it comes from

A retry count, tick budget, timeout, expiry or similar constant that wasn't measured carries a comment saying where the value comes from (the SDK's own value, a safety margin, a guess) and what to suspect if it turns out wrong.

_Why:_ `settle()`'s 10-tick budget and the fake's two-week record expiry carried no such note, so a reader couldn't tell a deliberate value from an arbitrary one, or know which to revisit when tests started flaking. See the comment on `settle()` in `test/arcgis-fake/index.ts` for the shape to follow.
