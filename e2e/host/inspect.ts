// What the host app lets the real-portal check read about this app's session
// record in the SDK's storage entry. Only the record's shape and the package's
// verdict on it leave the browser, never the record: it holds tokens, and a
// failed assertion prints the value it checked.
import type OAuthInfo from '@arcgis/core/identity/OAuthInfo.js';
import { sharingUrlOf } from '../../src/actions.js';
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

export interface HostHooks {
  /** This app's record in `storage`, or `undefined` if there is none. */
  storedRecord(storage: StorageName): RecordReport | undefined;
  /** Rewrites the stored record's `expires` to `minutesLeft` from now. */
  setMinutesLeft(storage: StorageName, minutesLeft: number): RecordReport;
  /** The registered OAuthInfo's `minTimeUntilExpiration`, in minutes. */
  minTimeUntilExpiration(): number;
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
  };
}
