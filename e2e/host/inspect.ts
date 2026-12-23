// What the host app lets the real-portal check read about this app's session
// record in the SDK's storage entry, and whether the portal still accepts its
// refresh token. Only the record's shape, the package's verdict on it and the
// portal's yes or no leave the browser, never the record or a token: a failed
// assertion prints the value it checked. For a kept `Portal`, its username, a
// query's total or its error message leave too. It also lets the check call
// signOut(), and carries a flag the /logout route sets once it has.
import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import type Portal from '@arcgis/core/portal/Portal.js';
import { sharingUrlOf, signOut } from '../../src/actions.js';
import { holdsSession, STORAGE_KEY } from '../../src/persistence.js';
import { loadedSdk } from '../../src/sdk.js';

export type StorageName = 'localStorage' | 'sessionStorage';

/** A record's fields and what each holds: `null`, or the value's type. */
export type RecordShape = Record<string, string | null>;

export interface RecordReport {
  shape: RecordShape;
  /** Whether `holdsSession` (src/persistence.ts) accepts the record. */
  holdsSession: boolean;
}

export type PortalQueryReport = { total: number } | { error: string };

export interface HostHooks {
  /** This app's record in `storage`, or `undefined` if there is none. */
  storedRecord(storage: StorageName): RecordReport | undefined;
  /** Rewrites the stored record's `expires` to `minutesLeft` from now. */
  setMinutesLeft(storage: StorageName, minutesLeft: number): RecordReport;
  /** The registered OAuthInfo's `minTimeUntilExpiration`, in minutes. */
  minTimeUntilExpiration(): number;
  /**
   * Keeps copies of the session's tokens in this page: the refresh token from
   * the stored record, and the access token from the SDK's credential. The
   * `portalAccepts…` hooks below try them after the session has ended.
   */
  holdTokens(storage: StorageName): void;
  /** Whether the portal still issues an access token for the held refresh token. */
  portalAcceptsHeldRefreshToken(): Promise<boolean>;
  /** Whether the portal still signs the held access token's user in. */
  portalAcceptsHeldAccessToken(): Promise<boolean>;
  /** Calls signOut(), and returns the message it threw, or `null` if it didn't throw. */
  trySignOut(): string | null;
  /** Loads a new `Portal` and keeps it in this page, so the check can use it after sign-out. */
  loadPortal(): Promise<void>;
  portalUsername(): string | null;
  queryPortal(query: string): Promise<PortalQueryReport>;
  fetchUserItems(): Promise<PortalQueryReport>;
  /** Set once the /logout route has called signOut() and it returned. */
  signOutRan: boolean;
}

declare global {
  interface Window {
    __host: HostHooks;
  }
}

export function shapeOf(record: object): RecordShape {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, value === null ? null : typeof value]));
}

export function hostHooks(portalUrl: string): HostHooks {
  // The OAuthInfo the provider registered: the record's slot and the validity
  // rule come from it, as the package reads them.
  const oAuthInfo = (): OAuthInfo => {
    const info = loadedSdk()?.identityManager.findOAuthInfo(sharingUrlOf(portalUrl));
    if (!info) throw new Error('The provider has not registered its OAuthInfo yet');
    return info;
  };
  const read = (storage: StorageName) => {
    const info = oAuthInfo();
    const entry = JSON.parse(window[storage].getItem(STORAGE_KEY) ?? '{}');
    return { info, entry, record: entry[info.authNamespace]?.[info.portalUrl] as object | undefined };
  };
  const report = (record: object, info: OAuthInfo): RecordReport => ({
    shape: shapeOf(record),
    holdsSession: holdsSession(record, info),
  });
  // Kept in this page's memory only, like the session they came from.
  let held: { refreshToken: string; accessToken: string } | undefined;
  const heldTokens = () => {
    if (!held) throw new Error('No tokens are held: call holdTokens first');
    return held;
  };
  let portal: Portal | undefined;
  const loadedPortal = () => {
    if (!portal) throw new Error('No Portal is loaded: call loadPortal first');
    return portal;
  };
  const reportOf = async (run: () => Promise<{ total: number }>): Promise<PortalQueryReport> => {
    try {
      return { total: (await run()).total };
    } catch (error) {
      const { name, message } = error as { name?: string; message?: string };
      return { error: `${name}: ${message}` };
    }
  };
  // The portal's REST root, https forced as the SDK does (_getOAuthToken in
  // @arcgis/core identity/IdentityManagerBase.js).
  const restUrl = () => `${oAuthInfo().portalUrl.replace(/^http:/i, 'https:')}/sharing/rest`;
  // A rejection can come as an error object with HTTP 200, or as an error
  // status with or without a JSON body: read any of them as "no answer".
  const jsonOf = async (response: Response): Promise<Record<string, unknown> | null> => {
    const body: unknown = await response.json().catch(() => null);
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  };

  return {
    storedRecord(storage) {
      const { info, record } = read(storage);
      return record === undefined ? undefined : report(record, info);
    },
    setMinutesLeft(storage, minutesLeft) {
      const { info, entry, record } = read(storage);
      if (record === undefined) throw new Error(`No record to rewrite in ${storage}`);
      const rewritten = { ...record, expires: Date.now() + minutesLeft * 60_000 };
      entry[info.authNamespace][info.portalUrl] = rewritten;
      window[storage].setItem(STORAGE_KEY, JSON.stringify(entry));
      return report(rewritten, info);
    },
    minTimeUntilExpiration: () => oAuthInfo().minTimeUntilExpiration,
    holdTokens(storage) {
      const { record } = read(storage);
      const refreshToken = (record as { refreshToken?: unknown } | undefined)?.refreshToken;
      if (typeof refreshToken !== 'string' || !refreshToken) {
        throw new Error(`This app's record in ${storage} holds no refresh token`);
      }
      const accessToken = loadedSdk()?.identityManager.findCredential(sharingUrlOf(portalUrl))?.token;
      if (!accessToken) throw new Error('The SDK holds no credential with an access token for the portal');
      held = { refreshToken, accessToken };
    },
    async portalAcceptsHeldRefreshToken() {
      // The request the SDK sends to refresh a session's access token
      // (_getOAuthToken in @arcgis/core identity/IdentityManagerBase.js).
      const response = await fetch(`${restUrl()}/oauth2/token`, {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: heldTokens().refreshToken,
          client_id: oAuthInfo().appId ?? '',
          f: 'json',
        }),
      });
      return typeof (await jsonOf(response))?.access_token === 'string';
    },
    async portalAcceptsHeldAccessToken() {
      // `portals/self` answers anyone, but carries `user` only for a token it
      // accepts (see "/self: Portal Self" in the ArcGIS REST API reference).
      const query = new URLSearchParams({ f: 'json', token: heldTokens().accessToken });
      const response = await fetch(`${restUrl()}/portals/self?${query}`);
      return Boolean((await jsonOf(response))?.user);
    },
    trySignOut() {
      try {
        signOut();
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },
    async loadPortal() {
      const sdk = loadedSdk();
      if (!sdk) throw new Error('The provider has not loaded the SDK yet');
      const created = new sdk.Portal({ url: portalUrl });
      await created.load();
      portal = created;
    },
    portalUsername: () => loadedPortal().user?.username ?? null,
    queryPortal: (query) => reportOf(() => loadedPortal().queryItems({ query })),
    fetchUserItems: () =>
      reportOf(async () => {
        const { user } = loadedPortal();
        if (!user) throw new Error('The kept Portal has no user');
        return user.fetchItems();
      }),
    signOutRan: false,
  };
}
