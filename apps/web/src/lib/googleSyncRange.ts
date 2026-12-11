/** Keep in sync with apps/api/src/services/google-sync.ts */
export const GOOGLE_SYNC_LOOKBACK_MS = 14 * 86_400_000;
export const GOOGLE_SYNC_LOOKAHEAD_MS = 180 * 86_400_000;

export function defaultGoogleSyncRange(now = Date.now()): {
  start: string;
  end: string;
} {
  return {
    start: new Date(now - GOOGLE_SYNC_LOOKBACK_MS).toISOString(),
    end: new Date(now + GOOGLE_SYNC_LOOKAHEAD_MS).toISOString(),
  };
}
