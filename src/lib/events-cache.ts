export interface CachedEventStats {
  kpi: Record<string, unknown>;
  account_coverage: { total: number; requested: number; pending: number; pct: number };
  tpo_coverage: { total: number; requested: number; pending: number; pct: number };
  tracking_summary: {
    no_ip_data_count: number;
    unavailable_count: number;
    requested_count: number;
    replied_count: number;
    received_count: number;
    distinct_letters: number;
    total_networks: number;
  };
  top_networks: Array<{ label: string; value: number }>;
  top_countries: Array<{ label: string; value: number }>;
  category_breakdown: {
    MOBILE_TH: number;
    HOME_TH: number;
    IDC_CLOUD_VPN: number;
    FOREIGN_ISP: number;
    UNKNOWN: number;
  };
  filter_options: {
    countries: string[];
    networks: string[];
  };
  expiresAt: number;
}

const TTL_MS = 60_000; // 60 seconds
const MAX_ENTRIES = 50;

const globalCache = globalThis as unknown as {
  eventsStatsCache?: Map<string, CachedEventStats>;
  analyticsCache?: Map<string, unknown>;
  colValuesCache?: Map<string, unknown>;
};

function getCacheMap(): Map<string, CachedEventStats> {
  if (!globalCache.eventsStatsCache) {
    globalCache.eventsStatsCache = new Map();
  }
  return globalCache.eventsStatsCache;
}

export function getCachedEventStats(key: string): CachedEventStats | null {
  const map = getCacheMap();
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry;
}

export function setCachedEventStats(
  key: string,
  stats: Omit<CachedEventStats, "expiresAt">
): void {
  const map = getCacheMap();
  if (map.size >= MAX_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, {
    ...stats,
    expiresAt: Date.now() + TTL_MS,
  });
}

export function invalidateEventsStatsCache(): void {
  getCacheMap().clear();
  globalCache.analyticsCache?.clear();
  globalCache.colValuesCache?.clear();
}
