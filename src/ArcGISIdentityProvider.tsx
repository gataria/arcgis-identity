import { useState } from 'react';
import type { ArcGISIdentityProviderProps, ArcGISIdentityStatus } from './types.js';

export function ArcGISIdentityProvider({ fallback, children }: ArcGISIdentityProviderProps) {
  const [status] = useState<ArcGISIdentityStatus>('connecting');

  if (status === 'authenticated') return <>{children}</>;
  return <>{fallback?.({ status })}</>;
}
