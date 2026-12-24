import type Portal from '@arcgis/core/portal/Portal.js';
import { useContext, useSyncExternalStore } from 'react';
import {
  type ArcGISIdentitySession,
  PortalContext,
  SessionContext,
  TokenContext,
  useRequiredContext,
} from './context.js';
import type { ArcGISTokenRef } from './tokenStore.js';

/**
 * The session: where it is, and the actions that change it. Usable in the
 * provider's `children` and in its `fallback`, so the host can render its own
 * "connecting", "no access" and "signed out" UI from the same state.
 *
 * The returned object:
 * - `status`: where the session is (`connecting`, `authorizing`, `authenticated`,
 *   `unauthorized`, `signedOut`, `signInRequired` or `error`). `children` render
 *   only in `authenticated`.
 * - `error`: what sign-in, loading the `Portal` or `authorize` threw, set only in `error`.
 * - `signOut()`: signs the user out of this app, on every portal, and drops any
 *   persisted session. Call it from `children`. Before the SDK has restored the
 *   stored session (e.g. while `connecting`), it throws (see `signOut()`).
 * - `refresh(resourceUrl?)`: refreshes the token for the portal (or `resourceUrl`)
 *   and resolves to it. In `signedOut`, `signInRequired`, `error` or `unauthorized`
 *   it signs in again instead, re-running `authorize`, and resolves to `null`.
 *   With `signInPrompt="onRequest"`, that sign-in doesn't open the portal's
 *   sign-in page: if no session is stored, it lands in `signInRequired` again.
 * - `signIn()`: in `signInRequired`, `signedOut` or `error`, reuses a stored
 *   session, else opens the portal's sign-in page.
 * - `persistencePromptPending`: the user should be asked whether to stay signed
 *   in after the tab closes. The host renders the prompt and answers with
 *   `persist()` (keep the session) or `dismissPersistencePrompt()` (this tab only).
 *
 * It does not carry the token: read that with `useArcgisToken()` or
 * `useArcgisTokenValue()`. The object is memoized on `status`, `error`,
 * `persistencePromptPending` and the portal; the token is not among them.
 *
 * @throws If called outside `<ArcGISIdentityProvider>`.
 *
 * @example
 * function PersistencePrompt() {
 *   const { persistencePromptPending, persist, dismissPersistencePrompt } = useArcgisIdentity();
 *   if (!persistencePromptPending) return null;
 *   return (
 *     <dialog open>
 *       Stay signed in on this device?
 *       <button onClick={persist}>Yes</button>
 *       <button onClick={dismissPersistencePrompt}>This tab only</button>
 *     </dialog>
 *   );
 * }
 */
export function useArcgisIdentity(): ArcGISIdentitySession {
  return useRequiredContext(SessionContext, 'useArcgisIdentity');
}

/**
 * The token as a stable ref. A token refresh updates `current` without
 * re-rendering the caller, so e.g. an `<arcgis-map>` never flashes.
 *
 * Inside the provider's `children`, reading `current` never throws while the
 * caller is still mounted, including in its cleanup. "Never throws" doesn't
 * mean "always usable":
 * - A cleanup that runs because `children` unmount on sign-out reads the token
 *   the session ended with. It may already be revoked.
 * - A read that outlives sign-out (after an `await`, in a timer) throws
 *   instead. Read `current` where you use the token, not into a variable
 *   before an `await`: a captured value doesn't throw, it sends the old token.
 *   Cancel in-flight work in your effect cleanup (e.g. an `AbortController`).
 *
 * @returns A ref whose identity never changes.
 * @throws If called outside `<ArcGISIdentityProvider>`. Reading `current`
 * throws when there is no token (before sign-in completes, or after sign-out).
 *
 * @example
 * function FeatureCount({ layerUrl }: { layerUrl: string }) {
 *   const tokenRef = useArcgisToken();
 *   const [count, setCount] = useState<number>();
 *
 *   useEffect(() => {
 *     const controller = new AbortController();
 *     fetch(`${layerUrl}/query?f=json&where=1=1&returnCountOnly=true&token=${tokenRef.current}`, {
 *       signal: controller.signal,
 *     })
 *       .then((response) => response.json())
 *       .then((body) => {
 *         // ArcGIS REST reports errors (e.g. a revoked token) with HTTP 200.
 *         if (body.error) throw new Error(body.error.message);
 *         setCount(body.count);
 *       })
 *       .catch((error) => {
 *         if (!controller.signal.aborted) console.error(error);
 *       });
 *     return () => controller.abort(); // stop work that would outlive sign-out
 *   }, [layerUrl, tokenRef]);
 *
 *   return <p>{count ?? '…'} features</p>;
 * }
 */
export function useArcgisToken(): ArcGISTokenRef {
  return useRequiredContext(TokenContext, 'useArcgisToken').ref;
}

/**
 * The token as a value: opt in to re-rendering on every token change. Use it
 * only where a component must render the token itself (e.g. pass it as a prop
 * to something that cannot read a ref); prefer `useArcgisToken()` elsewhere,
 * since every refresh re-renders the caller.
 *
 * @returns The current token, or `null` when there is none (before sign-in
 * completes, or after sign-out). Never throws on a missing token.
 * @throws If called outside `<ArcGISIdentityProvider>`.
 */
export function useArcgisTokenValue(): string | null {
  const store = useRequiredContext(TokenContext, 'useArcgisTokenValue');
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/**
 * The ArcGIS `Portal` for the provider's `portalUrl`, already loaded, with the
 * signed-in user in `user`. Use it to show who is signed in, or to query the
 * portal's items, without each component loading a `Portal` of its own.
 *
 * The provider loads a new `Portal` each time the user signs in (not
 * `Portal.getDefault()`), before `authorize` runs. Token refreshes keep the
 * same one, and don't re-render the caller. `user` holds what the portal
 * reported at sign-in: a later profile change shows at the next sign-in.
 *
 * Don't use the `Portal` after sign-out. One you kept still reports the old
 * `user`, but its queries go out without a token. If the portal refuses one,
 * the SDK can send the user to the portal's sign-in page. So cancel work that
 * uses it in your effect cleanup, e.g. by passing an `AbortController`'s
 * `signal` to `queryItems()`.
 *
 * `user.thumbnailUrl` has the access token in it: don't log, store or share it.
 *
 * @throws If called in the provider's `fallback`, where no `Portal` is
 * available, or outside `<ArcGISIdentityProvider>`.
 *
 * @example
 * function Avatar() {
 *   const { user } = useArcgisPortal();
 *   if (!user) return null; // for TypeScript: the SDK types `user` as nullable
 *   return <img src={user.thumbnailUrl ?? '/default-avatar.png'} alt={user.fullName ?? ''} />;
 * }
 */
export function useArcgisPortal(): Portal {
  useRequiredContext(SessionContext, 'useArcgisPortal');
  const portal = useContext(PortalContext);
  if (!portal) {
    throw new Error(
      "useArcgisPortal() must be used in <ArcGISIdentityProvider>'s `children`, not in its `fallback`: there is no " +
        'loaded Portal until the session is `authenticated`.',
    );
  }
  return portal;
}
