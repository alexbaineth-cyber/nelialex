import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  DollarSign,
  Globe,
  RefreshCw,
} from 'lucide-react';

interface Ga4Data {
  status: 'connected' | 'not_configured' | 'error';
  propertyId: string | null;
  realtimeActiveUsers: number | null;
  totals: {
    activeUsers: number;
    newUsers: number;
    sessions: number;
    screenPageViews: number;
    engagedSessions: number;
    avgSessionDurationSec: number;
  } | null;
  daily: Array<{
    date: string;
    activeUsers: number;
    sessions: number;
    screenPageViews: number;
  }>;
  topCountries: Array<{
    country: string;
    activeUsers: number;
    sessions: number;
  }>;
  missingSecrets: string[];
  message: string;
}

interface UnityAdsData {
  status: 'connected' | 'not_configured' | 'error';
  organizationId: string | null;
  gameId: string | null;
  totals: {
    revenueUsd: number;
    adRequests: number;
    impressions: number;
    starts: number;
    available: number;
    ecpmUsd: number;
    fillRatePct: number;
  } | null;
  daily: Array<{
    date: string;
    revenueUsd: number;
    adRequests: number;
    impressions: number;
    starts: number;
    available: number;
  }>;
  missingSecrets: string[];
  message: string;
}

interface AdsterraAdsData {
  status: 'connected' | 'not_configured' | 'error';
  totals: {
    revenueUsd: number;
    impressions: number;
    clicks: number;
    ctrPct: number;
    cpmUsd: number;
  } | null;
  daily: Array<{
    date: string;
    revenueUsd: number;
    impressions: number;
    clicks: number;
    ctrPct: number;
    cpmUsd: number;
  }>;
  missingSecrets: string[];
  message: string;
}

interface ExternalAnalyticsResponse {
  fetchedAt: string;
  rangeDays: number;
  ga4: Ga4Data;
  unityAds: UnityAdsData;
  adsterra: AdsterraAdsData;
}

interface ExternalAnalyticsCardProps {
  adminToken: string;
}

const RANGE_OPTIONS = [7, 14, 30] as const;

function formatDuration(sec: number): string {
  if (!sec || sec < 1) return '0s';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export const ExternalAnalyticsCard: React.FC<ExternalAnalyticsCardProps> = ({
  adminToken,
}) => {
  const [rangeDays, setRangeDays] = useState<number>(30);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [data, setData] = useState<ExternalAnalyticsResponse | null>(null);

  const loadAnalytics = useCallback(
    async (days: number, refresh = false) => {
      if (!adminToken) return;
      setLoading(true);
      setError('');
      try {
        const res = await fetch(
          `/api/admin/external-analytics?days=${days}${refresh ? '&refresh=1' : ''}`,
          {
            headers: { Authorization: `Bearer ${adminToken}` },
          }
        );
        if (!res.ok) {
          throw new Error(`Request failed (HTTP ${res.status})`);
        }
        const json = (await res.json()) as ExternalAnalyticsResponse;
        setData(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load analytics.');
      } finally {
        setLoading(false);
      }
    },
    [adminToken]
  );

  useEffect(() => {
    loadAnalytics(rangeDays, false);
  }, [rangeDays, loadAnalytics]);

  const ga4MaxDaily = Math.max(
    1,
    ...(data?.ga4.daily.map((d) => d.activeUsers) || [0])
  );
  const unityMaxDaily = Math.max(
    0.01,
    ...(data?.unityAds.daily.map((d) => d.revenueUsd) || [0])
  );
  const adsterraMaxDaily = Math.max(
    0.01,
    ...(data?.adsterra?.daily.map((d) => d.revenueUsd) || [0])
  );

  const renderStatus = (status: 'connected' | 'not_configured' | 'error') => {
    if (status === 'connected') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Connected
        </span>
      );
    }
    if (status === 'error') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300">
          <AlertTriangle className="h-3.5 w-3.5" />
          Error
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
        <AlertTriangle className="h-3.5 w-3.5" />
        Setup Needed
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-sm sm:text-base font-bold text-white">
            Connected App, Unity Ads &amp; Adsterra Analytics
          </h2>
          <p className="text-[11px] text-zinc-400">
            Fetched securely on the server using environment secrets — keys are never exposed in the browser.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-[#0D0D14] p-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setRangeDays(opt)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  rangeDays === opt
                    ? 'bg-[#F41E83] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {opt}d
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => loadAnalytics(rangeDays, true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-sky-500/20 bg-sky-500/8 px-4 py-3">
            <p className="text-[11px] font-medium text-sky-200/80">
              App Active Users ({data.rangeDays}d)
            </p>
            <p className="mt-0.5 font-mono-tabular text-xl font-extrabold text-white">
              {data.ga4.status === 'connected' && data.ga4.totals
                ? data.ga4.totals.activeUsers.toLocaleString()
                : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/8 px-4 py-3">
            <p className="text-[11px] font-medium text-emerald-200/80">
              Unity Ads + Adsterra ({data.rangeDays}d)
            </p>
            <p className="mt-0.5 font-mono-tabular text-xl font-extrabold text-emerald-300">
              {data.unityAds.status === 'connected' || data.adsterra?.status === 'connected'
                ? `$${(
                    (data.unityAds.totals?.revenueUsd || 0) +
                    (data.adsterra?.totals?.revenueUsd || 0)
                  ).toFixed(2)}`
                : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-[#F41E83]/20 bg-[#F41E83]/8 px-4 py-3">
            <p className="text-[11px] font-medium text-pink-200/80">
              Combined Ad Impressions ({data.rangeDays}d)
            </p>
            <p className="mt-0.5 font-mono-tabular text-xl font-extrabold text-white">
              {data.unityAds.status === 'connected' || data.adsterra?.status === 'connected'
                ? (
                    (data.unityAds.totals?.impressions || 0) +
                    (data.adsterra?.totals?.impressions || 0)
                  ).toLocaleString()
                : '—'}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Google Analytics 4 Data API */}
        <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/25">
                <BarChart3 className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-white truncate">
                  Google Analytics 4 Data API
                </h3>
                <p className="text-[11px] text-zinc-400 font-mono-tabular truncate">
                  Property: {data?.ga4.propertyId || 'Not set'}
                </p>
              </div>
            </div>
            {data && renderStatus(data.ga4.status)}
          </div>

          {!data && loading ? (
            <p className="text-xs text-zinc-400">Loading GA4 report…</p>
          ) : data?.ga4.status === 'connected' && data.ga4.totals ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {[
                  {
                    label: 'Realtime Active',
                    value:
                      data.ga4.realtimeActiveUsers !== null
                        ? data.ga4.realtimeActiveUsers.toLocaleString()
                        : '—',
                    tone: 'text-emerald-300',
                  },
                  {
                    label: `Active Users (${data.rangeDays}d)`,
                    value: data.ga4.totals.activeUsers.toLocaleString(),
                    tone: 'text-sky-300',
                  },
                  {
                    label: 'New Users',
                    value: data.ga4.totals.newUsers.toLocaleString(),
                    tone: 'text-white',
                  },
                  {
                    label: 'Sessions',
                    value: data.ga4.totals.sessions.toLocaleString(),
                    tone: 'text-white',
                  },
                  {
                    label: 'Views / Screens',
                    value: data.ga4.totals.screenPageViews.toLocaleString(),
                    tone: 'text-[#F41E83]',
                  },
                  {
                    label: 'Avg. Session',
                    value: formatDuration(data.ga4.totals.avgSessionDurationSec),
                    tone: 'text-zinc-200',
                  },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-lg border border-white/8 bg-[#0D0D14] px-3 py-2.5"
                  >
                    <p className="text-[10px] text-zinc-400 truncate">{metric.label}</p>
                    <p className={`mt-0.5 font-mono-tabular text-base font-bold ${metric.tone}`}>
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>

              {data.ga4.daily.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Daily Active Users
                  </p>
                  <div className="flex h-16 items-end gap-1 rounded-lg border border-white/8 bg-[#0D0D14] p-2">
                    {data.ga4.daily.slice(-21).map((row) => {
                      const heightPct = Math.max(
                        6,
                        Math.round((row.activeUsers / ga4MaxDaily) * 100)
                      );
                      return (
                        <div
                          key={row.date}
                          title={`${row.date}: ${row.activeUsers.toLocaleString()} users, ${row.sessions.toLocaleString()} sessions`}
                          className="flex-1 rounded-t bg-sky-400/75 hover:bg-sky-300 transition-colors"
                          style={{ height: `${heightPct}%` }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {data.ga4.topCountries.length > 0 && (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    <Globe className="h-3 w-3" /> Top Countries
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    {data.ga4.topCountries.slice(0, 6).map((c) => (
                      <div
                        key={c.country}
                        className="flex items-center justify-between gap-2 rounded bg-white/5 px-2.5 py-1.5"
                      >
                        <span className="truncate text-zinc-200">{c.country}</span>
                        <span className="font-mono-tabular font-semibold text-sky-300">
                          {c.activeUsers.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-lg border border-white/10 bg-[#0D0D14] p-3.5 space-y-2 text-xs text-zinc-300">
              <p>{data?.ga4.message || 'GA4 Data API is not connected yet.'}</p>
              {data?.ga4.missingSecrets && data.ga4.missingSecrets.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {data.ga4.missingSecrets.map((name) => (
                    <code
                      key={name}
                      className="rounded bg-white/8 px-2 py-0.5 font-mono-tabular text-[11px] text-amber-300"
                    >
                      {name}
                    </code>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Unity Ads Monetization Analytics */}
        <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                <DollarSign className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-white truncate">
                  Unity Ads Analytics
                </h3>
                <p className="text-[11px] text-zinc-400 font-mono-tabular truncate">
                  Org: {data?.unityAds.organizationId || 'Not set'}
                  {data?.unityAds.gameId ? ` · Game: ${data.unityAds.gameId}` : ''}
                </p>
              </div>
            </div>
            {data && renderStatus(data.unityAds.status)}
          </div>

          {!data && loading ? (
            <p className="text-xs text-zinc-400">Loading Unity Ads report…</p>
          ) : data?.unityAds.status === 'connected' && data.unityAds.totals ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {[
                  {
                    label: `Revenue (${data.rangeDays}d)`,
                    value: `$${data.unityAds.totals.revenueUsd.toFixed(2)}`,
                    tone: 'text-emerald-300',
                  },
                  {
                    label: 'eCPM',
                    value: `$${data.unityAds.totals.ecpmUsd.toFixed(2)}`,
                    tone: 'text-sky-300',
                  },
                  {
                    label: 'Fill Rate',
                    value: `${data.unityAds.totals.fillRatePct.toFixed(1)}%`,
                    tone: 'text-white',
                  },
                  {
                    label: 'Ad Requests',
                    value: data.unityAds.totals.adRequests.toLocaleString(),
                    tone: 'text-zinc-200',
                  },
                  {
                    label: 'Impressions',
                    value: data.unityAds.totals.impressions.toLocaleString(),
                    tone: 'text-[#F41E83]',
                  },
                  {
                    label: 'Ad Starts',
                    value: data.unityAds.totals.starts.toLocaleString(),
                    tone: 'text-zinc-200',
                  },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-lg border border-white/8 bg-[#0D0D14] px-3 py-2.5"
                  >
                    <p className="text-[10px] text-zinc-400 truncate">{metric.label}</p>
                    <p className={`mt-0.5 font-mono-tabular text-base font-bold ${metric.tone}`}>
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>

              {data.unityAds.daily.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Daily Revenue (USD)
                  </p>
                  <div className="flex h-16 items-end gap-1 rounded-lg border border-white/8 bg-[#0D0D14] p-2">
                    {data.unityAds.daily.slice(-21).map((row) => {
                      const heightPct = Math.max(
                        6,
                        Math.round((row.revenueUsd / unityMaxDaily) * 100)
                      );
                      return (
                        <div
                          key={row.date}
                          title={`${row.date}: $${row.revenueUsd.toFixed(2)} · ${row.impressions.toLocaleString()} impressions`}
                          className="flex-1 rounded-t bg-emerald-400/75 hover:bg-emerald-300 transition-colors"
                          style={{ height: `${heightPct}%` }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-lg border border-white/10 bg-[#0D0D14] p-3.5 space-y-2 text-xs text-zinc-300">
              <p>{data?.unityAds.message || 'Unity Ads Analytics is not connected yet.'}</p>
              {data?.unityAds.missingSecrets && data.unityAds.missingSecrets.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {data.unityAds.missingSecrets.map((name) => (
                    <code
                      key={name}
                      className="rounded bg-white/8 px-2 py-0.5 font-mono-tabular text-[11px] text-amber-300"
                    >
                      {name}
                    </code>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Adsterra Publisher Stats */}
        <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4 xl:col-span-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F41E83]/15 text-[#F41E83] border border-[#F41E83]/25">
                <DollarSign className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-white truncate">
                  Adsterra Publisher Analytics
                </h3>
                <p className="text-[11px] text-zinc-400 truncate">
                  Live web banner, native, social bar &amp; VAST earnings
                </p>
              </div>
            </div>
            {data?.adsterra && renderStatus(data.adsterra.status)}
          </div>

          {!data && loading ? (
            <p className="text-xs text-zinc-400">Loading Adsterra report…</p>
          ) : data?.adsterra?.status === 'connected' && data.adsterra.totals ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {[
                  {
                    label: `Revenue (${data.rangeDays}d)`,
                    value: `$${data.adsterra.totals.revenueUsd.toFixed(2)}`,
                    tone: 'text-emerald-300',
                  },
                  {
                    label: 'CPM',
                    value: `$${data.adsterra.totals.cpmUsd.toFixed(2)}`,
                    tone: 'text-sky-300',
                  },
                  {
                    label: 'CTR',
                    value: `${data.adsterra.totals.ctrPct.toFixed(2)}%`,
                    tone: 'text-white',
                  },
                  {
                    label: 'Impressions',
                    value: data.adsterra.totals.impressions.toLocaleString(),
                    tone: 'text-[#F41E83]',
                  },
                  {
                    label: 'Clicks',
                    value: data.adsterra.totals.clicks.toLocaleString(),
                    tone: 'text-zinc-200',
                  },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-lg border border-white/8 bg-[#0D0D14] px-3 py-2.5"
                  >
                    <p className="text-[10px] text-zinc-400 truncate">{metric.label}</p>
                    <p className={`mt-0.5 font-mono-tabular text-base font-bold ${metric.tone}`}>
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>

              {data.adsterra.daily.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Daily Revenue (USD)
                  </p>
                  <div className="flex h-16 items-end gap-1 rounded-lg border border-white/8 bg-[#0D0D14] p-2">
                    {data.adsterra.daily.slice(-21).map((row) => {
                      const heightPct = Math.max(
                        6,
                        Math.round((row.revenueUsd / adsterraMaxDaily) * 100)
                      );
                      return (
                        <div
                          key={row.date}
                          title={`${row.date}: $${row.revenueUsd.toFixed(2)} · ${row.impressions.toLocaleString()} impressions`}
                          className="flex-1 rounded-t bg-[#F41E83]/75 hover:bg-[#F41E83] transition-colors"
                          style={{ height: `${heightPct}%` }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-lg border border-white/10 bg-[#0D0D14] p-3.5 space-y-2 text-xs text-zinc-300">
              <p>{data?.adsterra?.message || 'Adsterra Analytics is not connected yet.'}</p>
              {data?.adsterra?.missingSecrets && data.adsterra.missingSecrets.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {data.adsterra.missingSecrets.map((name) => (
                    <code
                      key={name}
                      className="rounded bg-white/8 px-2 py-0.5 font-mono-tabular text-[11px] text-amber-300"
                    >
                      {name}
                    </code>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
