import crypto from 'crypto';

export interface Ga4DailyRow {
  date: string;
  activeUsers: number;
  sessions: number;
  screenPageViews: number;
}

export interface Ga4CountryRow {
  country: string;
  activeUsers: number;
  sessions: number;
}

export interface Ga4ExternalReport {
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
  daily: Ga4DailyRow[];
  topCountries: Ga4CountryRow[];
  missingSecrets: string[];
  message: string;
}

export interface UnityDailyRow {
  date: string;
  revenueUsd: number;
  adRequests: number;
  impressions: number;
  starts: number;
  available: number;
}

export interface UnityExternalReport {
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
  daily: UnityDailyRow[];
  missingSecrets: string[];
  message: string;
}

export interface AdsterraDailyRow {
  date: string;
  revenueUsd: number;
  impressions: number;
  clicks: number;
  ctrPct: number;
  cpmUsd: number;
}

export interface AdsterraExternalReport {
  status: 'connected' | 'not_configured' | 'error';
  totals: {
    revenueUsd: number;
    impressions: number;
    clicks: number;
    ctrPct: number;
    cpmUsd: number;
  } | null;
  daily: AdsterraDailyRow[];
  missingSecrets: string[];
  message: string;
}

export interface ExternalAnalyticsPayload {
  fetchedAt: string;
  rangeDays: number;
  ga4: Ga4ExternalReport;
  unityAds: UnityExternalReport;
  adsterra: AdsterraExternalReport;
}

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const REPORT_CACHE_TTL_MS = 5 * 60 * 1000;
const reportCache = new Map<number, { expiresAt: number; payload: ExternalAnalyticsPayload }>();

let cachedGaToken: { token: string; expiresAt: number } | null = null;

const ALLOWED_UNITY_REDIRECT_HOST_RE =
  /(^|\.)(unity\.com|unity3d\.com|googleapis\.com|googleusercontent\.com|amazonaws\.com|cloudfront\.net)$/i;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower === '169.254.169.254' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(lower)) {
    return true;
  }
  return false;
}

function clampRangeDays(rawDays: unknown): number {
  const num = Number(rawDays);
  if (num === 7 || num === 14 || num === 30 || num === 90) return num;
  return 30;
}

function formatDateYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function normalizePrivateKeyPem(raw: string): string {
  return raw
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/\\n/g, '\n');
}

function resolveServiceAccountCredsFromEnv(): ServiceAccountCreds | null {
  const rawJson = (process.env.GA4_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    const parsed = parseServiceAccountJson(rawJson);
    if (parsed) return parsed;
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKeyRaw = (process.env.FIREBASE_PRIVATE_KEY || '').trim();
  if (clientEmail.includes('@') && privateKeyRaw.includes('PRIVATE KEY')) {
    return {
      client_email: clientEmail,
      private_key: normalizePrivateKeyPem(privateKeyRaw),
      token_uri: 'https://oauth2.googleapis.com/token',
    };
  }

  return null;
}

function parseServiceAccountJson(raw: string): ServiceAccountCreds | null {
  try {
    const trimmed = raw.trim();
    const decoded =
      trimmed.startsWith('{') ? trimmed : Buffer.from(trimmed, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded) as Partial<ServiceAccountCreds>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        client_email: parsed.client_email.trim(),
        private_key: normalizePrivateKeyPem(parsed.private_key),
        token_uri:
          typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://')
            ? parsed.token_uri
            : 'https://oauth2.googleapis.com/token',
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function getGoogleAnalyticsAccessToken(creds: ServiceAccountCreds): Promise<string> {
  if (cachedGaToken && cachedGaToken.expiresAt > Date.now() + 60_000) {
    return cachedGaToken.token;
  }

  const tokenUri = 'https://oauth2.googleapis.com/token';
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/analytics.readonly',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.private_key));
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const resp = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) {
    throw new Error(`Google OAuth token exchange failed (HTTP ${resp.status})`);
  }

  const json = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) {
    throw new Error('Google OAuth response did not include an access token.');
  }

  const expiresInSec = typeof json.expires_in === 'number' ? json.expires_in : 3600;
  cachedGaToken = {
    token: json.access_token,
    expiresAt: Date.now() + Math.max(120, expiresInSec) * 1000,
  };
  return json.access_token;
}

interface Ga4ReportRow {
  dimensionValues?: Array<{ value?: string }>;
  metricValues?: Array<{ value?: string }>;
}

interface Ga4ReportResponse {
  rows?: Ga4ReportRow[];
  totals?: Ga4ReportRow[];
}

function toNum(val: string | number | undefined): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

async function fetchGa4Report(rangeDays: number): Promise<Ga4ExternalReport> {
  const rawPropertyId = (process.env.GA4_PROPERTY_ID || '').trim();
  const propertyId = /^\d{4,20}$/.test(rawPropertyId) ? rawPropertyId : '';
  const hasJson = Boolean((process.env.GA4_SERVICE_ACCOUNT_JSON || '').trim());
  const hasSplitEmail = Boolean((process.env.FIREBASE_CLIENT_EMAIL || '').trim());
  const hasSplitKey = Boolean((process.env.FIREBASE_PRIVATE_KEY || '').trim());

  const missingSecrets: string[] = [];
  if (!propertyId) missingSecrets.push('GA4_PROPERTY_ID');
  if (!hasJson && !(hasSplitEmail && hasSplitKey)) {
    if (!hasSplitEmail) missingSecrets.push('FIREBASE_CLIENT_EMAIL');
    if (!hasSplitKey) missingSecrets.push('FIREBASE_PRIVATE_KEY');
  }

  if (missingSecrets.length > 0) {
    return {
      status: 'not_configured',
      propertyId: propertyId || null,
      realtimeActiveUsers: null,
      totals: null,
      daily: [],
      topCountries: [],
      missingSecrets,
      message:
        'Set GA4_PROPERTY_ID and either FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY or GA4_SERVICE_ACCOUNT_JSON in Secrets (and grant Viewer access in GA4).',
    };
  }

  const creds = resolveServiceAccountCredsFromEnv();
  if (!creds) {
    return {
      status: 'error',
      propertyId,
      realtimeActiveUsers: null,
      totals: null,
      daily: [],
      topCountries: [],
      missingSecrets: ['FIREBASE_PRIVATE_KEY'],
      message:
        'Service account credentials could not be parsed. Verify FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY (or GA4_SERVICE_ACCOUNT_JSON).',
    };
  }

  try {
    const accessToken = await getGoogleAnalyticsAccessToken(creds);
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    };
    const baseUrl = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}`;

    const [summaryRes, countryRes, realtimeRes] = await Promise.all([
      fetch(`${baseUrl}:runReport`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          dateRanges: [{ startDate: `${rangeDays}daysAgo`, endDate: 'today' }],
          dimensions: [{ name: 'date' }],
          metrics: [
            { name: 'activeUsers' },
            { name: 'newUsers' },
            { name: 'sessions' },
            { name: 'screenPageViews' },
            { name: 'engagedSessions' },
            { name: 'averageSessionDuration' },
          ],
          metricAggregations: ['TOTAL'],
          orderBys: [{ dimension: { dimensionName: 'date' } }],
          limit: String(Math.min(100, rangeDays + 2)),
        }),
        signal: AbortSignal.timeout(12_000),
      }),
      fetch(`${baseUrl}:runReport`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          dateRanges: [{ startDate: `${rangeDays}daysAgo`, endDate: 'today' }],
          dimensions: [{ name: 'country' }],
          metrics: [{ name: 'activeUsers' }, { name: 'sessions' }],
          orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
          limit: '8',
        }),
        signal: AbortSignal.timeout(12_000),
      }),
      fetch(`${baseUrl}:runRealtimeReport`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          metrics: [{ name: 'activeUsers' }],
        }),
        signal: AbortSignal.timeout(10_000),
      }),
    ]);

    if (!summaryRes.ok) {
      return {
        status: 'error',
        propertyId,
        realtimeActiveUsers: null,
        totals: null,
        daily: [],
        topCountries: [],
        missingSecrets: [],
        message:
          summaryRes.status === 403
            ? `GA4 denied access (HTTP 403). Add the service account email as a Viewer in GA4 property ${propertyId} and enable the Google Analytics Data API.`
            : `GA4 Data API returned HTTP ${summaryRes.status}.`,
      };
    }

    const summaryJson = (await summaryRes.json()) as Ga4ReportResponse;
    const totalVals = summaryJson.totals?.[0]?.metricValues || [];
    const daily: Ga4DailyRow[] = (summaryJson.rows || []).map((row) => {
      const rawDate = row.dimensionValues?.[0]?.value || '';
      const formattedDate =
        /^\d{8}$/.test(rawDate)
          ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`
          : rawDate;
      return {
        date: formattedDate,
        activeUsers: Math.round(toNum(row.metricValues?.[0]?.value)),
        sessions: Math.round(toNum(row.metricValues?.[2]?.value)),
        screenPageViews: Math.round(toNum(row.metricValues?.[3]?.value)),
      };
    });

    const countryJson = countryRes.ok ? ((await countryRes.json()) as Ga4ReportResponse) : {};
    const topCountries: Ga4CountryRow[] = (countryJson.rows || [])
      .map((row) => ({
        country: String(row.dimensionValues?.[0]?.value || 'Unknown').slice(0, 64),
        activeUsers: Math.round(toNum(row.metricValues?.[0]?.value)),
        sessions: Math.round(toNum(row.metricValues?.[1]?.value)),
      }))
      .filter((c) => c.activeUsers > 0 || c.sessions > 0);

    let realtimeActiveUsers: number | null = null;
    if (realtimeRes.ok) {
      const rtJson = (await realtimeRes.json()) as Ga4ReportResponse;
      realtimeActiveUsers = Math.round(toNum(rtJson.rows?.[0]?.metricValues?.[0]?.value));
    }

    const fallbackUsers = daily.reduce((sum, r) => sum + r.activeUsers, 0);
    const fallbackSessions = daily.reduce((sum, r) => sum + r.sessions, 0);
    const fallbackViews = daily.reduce((sum, r) => sum + r.screenPageViews, 0);

    return {
      status: 'connected',
      propertyId,
      realtimeActiveUsers,
      totals: {
        activeUsers: totalVals.length > 0 ? Math.round(toNum(totalVals[0]?.value)) : fallbackUsers,
        newUsers: totalVals.length > 1 ? Math.round(toNum(totalVals[1]?.value)) : 0,
        sessions: totalVals.length > 2 ? Math.round(toNum(totalVals[2]?.value)) : fallbackSessions,
        screenPageViews:
          totalVals.length > 3 ? Math.round(toNum(totalVals[3]?.value)) : fallbackViews,
        engagedSessions: totalVals.length > 4 ? Math.round(toNum(totalVals[4]?.value)) : 0,
        avgSessionDurationSec:
          totalVals.length > 5 ? Math.round(toNum(totalVals[5]?.value)) : 0,
      },
      daily,
      topCountries,
      missingSecrets: [],
      message: `Connected to GA4 property ${propertyId}.`,
    };
  } catch (err) {
    return {
      status: 'error',
      propertyId,
      realtimeActiveUsers: null,
      totals: null,
      daily: [],
      topCountries: [],
      missingSecrets: [],
      message: err instanceof Error ? err.message : 'Unable to reach Google Analytics Data API.',
    };
  }
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

async function fetchUnityAdsReport(rangeDays: number): Promise<UnityExternalReport> {
  const rawOrgId = (process.env.UNITY_ORG_ID || '').trim();
  const rawApiKey = (
    process.env.UNITY_STATS_API_KEY ||
    process.env.UNITY_ADS_API_KEY ||
    ''
  ).trim();
  const rawGameId = (process.env.UNITY_GAME_ID || '').trim();

  const organizationId = /^\d{4,24}$/.test(rawOrgId) ? rawOrgId : '';
  const gameId = /^\d{4,20}$/.test(rawGameId) ? rawGameId : '';

  const missingSecrets: string[] = [];
  if (!organizationId) missingSecrets.push('UNITY_ORG_ID');
  if (!rawApiKey) missingSecrets.push('UNITY_STATS_API_KEY');

  if (missingSecrets.length > 0) {
    return {
      status: 'not_configured',
      organizationId: organizationId || null,
      gameId: gameId || null,
      totals: null,
      daily: [],
      missingSecrets,
      message:
        'Set UNITY_ORG_ID, UNITY_GAME_ID, and UNITY_STATS_API_KEY (or UNITY_ADS_API_KEY) in Secrets to load live Unity Ads revenue & impression stats.',
    };
  }

  try {
    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - (rangeDays - 1) * 86_400_000);
    const params = new URLSearchParams({
      start: formatDateYmd(startDate),
      end: formatDateYmd(endDate),
      fields: 'adrequest_count,start_count,view_count,available_sum,revenue_sum',
      scale: 'day',
    });
    if (gameId) {
      params.set('gameIds', gameId);
    }

    const endpoint = `https://monetization.api.unity.com/stats/v1/operate/organizations/${organizationId}?${params.toString()}`;
    const initialRes = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Token ${rawApiKey}`,
        Accept: 'text/csv, application/json',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
    });

    let csvText = '';
    if (initialRes.status >= 300 && initialRes.status < 400) {
      const location = initialRes.headers.get('location') || '';
      if (!location) {
        throw new Error('Unity Ads API redirect did not include a signed CSV URL.');
      }
      const redirectUrl = new URL(location);
      if (
        redirectUrl.protocol !== 'https:' ||
        isPrivateOrLoopbackHost(redirectUrl.hostname) ||
        !ALLOWED_UNITY_REDIRECT_HOST_RE.test(redirectUrl.hostname)
      ) {
        throw new Error('Unity Ads API redirected to an unexpected host.');
      }
      const csvRes = await fetch(redirectUrl.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(12_000),
      });
      if (!csvRes.ok) {
        throw new Error(`Unity Ads CSV download failed (HTTP ${csvRes.status}).`);
      }
      csvText = await csvRes.text();
    } else if (initialRes.ok) {
      csvText = await initialRes.text();
    } else {
      return {
        status: 'error',
        organizationId,
        gameId: gameId || null,
        totals: null,
        daily: [],
        missingSecrets: [],
        message:
          initialRes.status === 401 || initialRes.status === 403
            ? 'Unity Ads API rejected the key or Organization ID (HTTP ' + initialRes.status + ').'
            : `Unity Ads API returned HTTP ${initialRes.status}.`,
      };
    }

    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      return {
        status: 'connected',
        organizationId,
        gameId: gameId || null,
        totals: {
          revenueUsd: 0,
          adRequests: 0,
          impressions: 0,
          starts: 0,
          available: 0,
          ecpmUsd: 0,
          fillRatePct: 0,
        },
        daily: [],
        missingSecrets: [],
        message: 'Connected to Unity Ads (no stats recorded in this date range).',
      };
    }

    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idxTimestamp = headers.findIndex((h) => h === 'timestamp' || h === 'date');
    const idxRevenue = headers.indexOf('revenue_sum');
    const idxRequests = headers.indexOf('adrequest_count');
    const idxViews = headers.indexOf('view_count');
    const idxStarts = headers.indexOf('start_count');
    const idxAvailable = headers.indexOf('available_sum');

    const byDate = new Map<string, UnityDailyRow>();
    for (let i = 1; i < lines.length; i += 1) {
      const cols = parseCsvLine(lines[i]);
      const rawDate = idxTimestamp >= 0 ? cols[idxTimestamp] || '' : '';
      const dateKey = rawDate.slice(0, 10) || `day-${i}`;
      const existing = byDate.get(dateKey) || {
        date: dateKey,
        revenueUsd: 0,
        adRequests: 0,
        impressions: 0,
        starts: 0,
        available: 0,
      };
      existing.revenueUsd += idxRevenue >= 0 ? toNum(cols[idxRevenue]) : 0;
      existing.adRequests += idxRequests >= 0 ? Math.round(toNum(cols[idxRequests])) : 0;
      existing.impressions += idxViews >= 0 ? Math.round(toNum(cols[idxViews])) : 0;
      existing.starts += idxStarts >= 0 ? Math.round(toNum(cols[idxStarts])) : 0;
      existing.available += idxAvailable >= 0 ? Math.round(toNum(cols[idxAvailable])) : 0;
      byDate.set(dateKey, existing);
    }

    const daily = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    const revenueUsd = Number(daily.reduce((s, r) => s + r.revenueUsd, 0).toFixed(4));
    const adRequests = daily.reduce((s, r) => s + r.adRequests, 0);
    const impressions = daily.reduce((s, r) => s + r.impressions, 0);
    const starts = daily.reduce((s, r) => s + r.starts, 0);
    const available = daily.reduce((s, r) => s + r.available, 0);
    const ecpmUsd = impressions > 0 ? Number(((revenueUsd / impressions) * 1000).toFixed(2)) : 0;
    const fillRatePct = adRequests > 0 ? Number(((available / adRequests) * 100).toFixed(1)) : 0;

    return {
      status: 'connected',
      organizationId,
      gameId: gameId || null,
      totals: {
        revenueUsd,
        adRequests,
        impressions,
        starts,
        available,
        ecpmUsd,
        fillRatePct,
      },
      daily,
      missingSecrets: [],
      message: `Connected to Unity Ads organization ${organizationId}.`,
    };
  } catch (err) {
    return {
      status: 'error',
      organizationId,
      gameId: gameId || null,
      totals: null,
      daily: [],
      missingSecrets: [],
      message: err instanceof Error ? err.message : 'Unable to reach Unity Ads Stats API.',
    };
  }
}

async function fetchAdsterraReport(rangeDays: number): Promise<AdsterraExternalReport> {
  const apiKey = (process.env.ADSTERRA_API_KEY || '').trim().replace(/^['"]|['"]$/g, '');
  if (!apiKey) {
    return {
      status: 'not_configured',
      totals: null,
      daily: [],
      missingSecrets: ['ADSTERRA_API_KEY'],
      message: 'Set ADSTERRA_API_KEY in Secrets to load live Adsterra revenue, CPM, and impressions.',
    };
  }

  try {
    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - (rangeDays - 1) * 86_400_000);
    const params = new URLSearchParams({
      start_date: formatDateYmd(startDate),
      finish_date: formatDateYmd(endDate),
    });
    params.append('group_by[]', 'date');

    const res = await fetch(`https://api3.adsterratools.com/publisher/stats.json?${params.toString()}`, {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      return {
        status: 'error',
        totals: null,
        daily: [],
        missingSecrets: [],
        message:
          res.status === 401 || res.status === 403
            ? `Adsterra API rejected the API key (HTTP ${res.status}).`
            : `Adsterra API returned HTTP ${res.status}.`,
      };
    }

    const json = (await res.json()) as {
      items?: Array<{
        date?: string;
        impressions?: number | string;
        impression?: number | string;
        clicks?: number | string;
        ctr?: number | string;
        cpm?: number | string;
        revenue?: number | string;
      }>;
    };

    const items = Array.isArray(json.items) ? json.items : [];
    const daily: AdsterraDailyRow[] = items
      .map((row) => ({
        date: String(row.date || '').slice(0, 10),
        revenueUsd: Number(toNum(row.revenue).toFixed(4)),
        impressions: Math.round(toNum(row.impressions ?? row.impression)),
        clicks: Math.round(toNum(row.clicks)),
        ctrPct: Number(toNum(row.ctr).toFixed(2)),
        cpmUsd: Number(toNum(row.cpm).toFixed(2)),
      }))
      .filter((r) => Boolean(r.date))
      .sort((a, b) => a.date.localeCompare(b.date));

    const revenueUsd = Number(daily.reduce((s, r) => s + r.revenueUsd, 0).toFixed(4));
    const impressions = daily.reduce((s, r) => s + r.impressions, 0);
    const clicks = daily.reduce((s, r) => s + r.clicks, 0);
    const ctrPct = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
    const cpmUsd = impressions > 0 ? Number(((revenueUsd / impressions) * 1000).toFixed(2)) : 0;

    return {
      status: 'connected',
      totals: {
        revenueUsd,
        impressions,
        clicks,
        ctrPct,
        cpmUsd,
      },
      daily,
      missingSecrets: [],
      message: 'Connected to Adsterra Publisher API.',
    };
  } catch (err) {
    return {
      status: 'error',
      totals: null,
      daily: [],
      missingSecrets: [],
      message: err instanceof Error ? err.message : 'Unable to reach Adsterra Publisher API.',
    };
  }
}

export async function getExternalAnalyticsPayload(options: {
  days?: unknown;
  forceRefresh?: boolean;
}): Promise<ExternalAnalyticsPayload> {
  const rangeDays = clampRangeDays(options.days);
  const cached = reportCache.get(rangeDays);
  if (!options.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }

  const [ga4, unityAds, adsterra] = await Promise.all([
    fetchGa4Report(rangeDays),
    fetchUnityAdsReport(rangeDays),
    fetchAdsterraReport(rangeDays),
  ]);

  const payload: ExternalAnalyticsPayload = {
    fetchedAt: new Date().toISOString(),
    rangeDays,
    ga4,
    unityAds,
    adsterra,
  };

  reportCache.set(rangeDays, {
    expiresAt: Date.now() + REPORT_CACHE_TTL_MS,
    payload,
  });

  return payload;
}
