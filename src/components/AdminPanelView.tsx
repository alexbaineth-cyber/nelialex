import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Database,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Globe,
  Languages,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { AdSkipConfig, ContentCategory, LanguageCode, MediaItem } from '../types/media';

interface CustomMovieDraft {
  id: string;
  order?: number;
  number?: number;
  title: string;
  streamUrl: string;
  streamDomainKey?: string;
  streamPath?: string;
  tmdbUrl?: string;
  imdbUrl?: string;
  tmdbId?: number;
  imdbId?: string;
  genre: string;
  country: string;
  year: number;
  lang?: string;
  language: string;
  swahiliNarrated: boolean;
  posterImage?: string;
  synopsisEn?: string;
}

interface AdminConfigPayload {
  authorized: boolean;
  adminEmail: string;
  legacyMovieJsonDisconnected?: boolean;
  streamDomains: Record<string, string>;
  customMovies: CustomMovieDraft[];
}

interface HongniuDomainRecord {
  id: string;
  label: string;
  baseUrl: string;
  apiEndpoint: string;
  format: 'json' | 'xml';
  status: 'healthy' | 'degraded' | 'unsupported' | 'failed';
  lastCheckedAt: number | null;
  lastLatencyMs: number | null;
  lastError?: string | null;
}

interface HongniuSyncState {
  activeDomainId: string;
  activeEndpoint: string;
  domains: HongniuDomainRecord[];
  lastSyncedAt: number | null;
  lastIncrementalAt: number | null;
  lastProcessedPage: number;
  totalRemotePages: number;
  totalRemoteRecords: number;
  importedCount: number;
  failedPages: number[];
  isRunning: boolean;
  scheduledSyncEnabled: boolean;
  lastError: string | null;
  logs: {
    timestamp: number;
    mode: string;
    message: string;
    imported: number;
    failed: number;
  }[];
}

interface DashboardPayload {
  authorized: boolean;
  adminEmail: string;
  legacyMovieJsonDisconnected: boolean;
  tmdbConfigured: boolean;
  counts: {
    total: number;
    movies: number;
    series: number;
    anime: number;
    shortDramas: number;
    swahiliNarrated: number;
    totalEpisodes: number;
  };
  syncState: HongniuSyncState;
  translationStats: {
    totalHongniu: number;
    translated: number;
    pending: number;
    failed: number;
    notNeeded: number;
    tmdbMatched: number;
    running: boolean;
    lastBatchAt: number | null;
  };
  telemetry: {
    totalPlays: number;
    playbackErrors: number;
    downloadErrors: number;
    gaMeasurementId?: string;
    totalPageViews?: number;
    uniqueVisitors?: number;
    activeVisitors15m?: number;
    activeVisitors24h?: number;
    topPages?: { path: string; views: number }[];
    mostWatched?: {
      mediaId: string;
      title: string;
      kind: string;
      image?: string;
      year?: number | null;
      plays: number;
    }[];
  };
  diagnostics: {
    duplicateCount: number;
    incompleteCount: number;
    embeddedAdCount: number;
    manualReviewCount?: number;
    excludedCount?: number;
  };
  items: {
    list: MediaItem[];
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface AdminPanelViewProps {
  user?: User | null;
  language: LanguageCode;
  catalog: MediaItem[];
  onSignIn?: () => void;
  onBackHome: () => void;
  onCatalogUpdated: () => Promise<void> | void;
}

type AdminTab = 'overview' | 'catalogue' | 'hongniu' | 'translation' | 'publish' | 'android';

const MAIN_GENRES = [
  'Action',
  'Animation',
  'Thriller',
  'Crime',
  'War',
  'Sci-Fi',
  'Comedy',
  'Adventure',
  'Horror',
  'Drama',
  'Romance',
];

const ADMIN_LANGUAGE_CODES = [
  { code: 'sw', label: 'Swahili Narrated (sw)' },
  { code: 'en', label: 'English (en)' },
  { code: 'zh', label: 'Chinese (zh)' },
  { code: 'ko', label: 'Korean (ko)' },
  { code: 'hi', label: 'Hindi (hi)' },
  { code: 'fr', label: 'French (fr)' },
  { code: 'es', label: 'Spanish (es)' },
  { code: 'pt', label: 'Portuguese (pt)' },
  { code: 'ar', label: 'Arabic (ar)' },
  { code: 'de', label: 'German (de)' },
];

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  onBackHome,
  onCatalogUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Server-verified in-memory admin session token (never persisted to browser storage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [passwordConfigured, setPasswordConfigured] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [config, setConfig] = useState<AdminConfigPayload | null>(null);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);

  // Catalogue management filters
  const [catPage, setCatPage] = useState(1);
  const [catSearch, setCatSearch] = useState('');
  const [catType, setCatType] = useState('all');
  const [catSource, setCatSource] = useState('all');
  const [catDiagnostic, setCatDiagnostic] = useState('all');

  // Metadata / Skip-Ad Edit Drawer state
  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSynopsis, setEditSynopsis] = useState('');
  const [editContentType, setEditContentType] = useState<ContentCategory>('movie');
  const [editTmdbId, setEditTmdbId] = useState('');
  const [editAspect, setEditAspect] = useState<'auto' | '16:9' | '9:16'>('auto');
  const [editVisibility, setEditVisibility] = useState<'public' | 'hidden'>('public');
  const [editRightsVerified, setEditRightsVerified] = useState(true);
  const [editReviewStatus, setEditReviewStatus] = useState<'approved' | 'manual_review' | 'rejected'>('approved');
  const [editAdConfig, setEditAdConfig] = useState<AdSkipConfig>({
    hasEmbeddedAd: false,
    adDurationSeconds: 330,
    skipWindowSeconds: 60,
    skipTargetSeconds: 330,
  });

  // Stream domain & publish movie form state
  const [hongniuDomain, setHongniuDomain] = useState('https://hn.bfvvs.com');
  const [movieNumber, setMovieNumber] = useState('1');
  const [title, setTitle] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const [refUrl, setRefUrl] = useState('');
  const [genre, setGenre] = useState('Action');
  const [country, setCountry] = useState('USA');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [posterImage, setPosterImage] = useState('');
  const [langCode, setLangCode] = useState('en');
  const [useHongniuLock, setUseHongniuLock] = useState(true);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);

  const isAuthorizedAdmin = Boolean(adminToken);

  useEffect(() => {
    let cancelled = false;
    setAuthChecking(true);
    fetch('/api/admin/auth/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { passwordConfigured?: boolean } | null) => {
        if (!cancelled && data) {
          setPasswordConfigured(Boolean(data.passwordConfigured));
        }
      })
      .catch(() => {
        // Keep login form ready
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadAllAdminData = useCallback(async () => {
    if (!adminToken) {
      setConfig(null);
      setDashboard(null);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        page: String(catPage),
        limit: '25',
        contentType: catType,
        source: catSource,
        diagnostic: catDiagnostic,
      });
      if (catSearch.trim()) params.set('q', catSearch.trim());

      const [cfgRes, dashRes] = await Promise.all([
        fetch('/api/admin/config', { headers: { Authorization: `Bearer ${adminToken}` } }),
        fetch(`/api/admin/dashboard?${params.toString()}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        }),
      ]);

      if (cfgRes.status === 401 || dashRes.status === 401) {
        setAdminToken(null);
        setConfig(null);
        setDashboard(null);
        setAuthError('Session expired. Sign in again.');
        return;
      }

      const cfgData = (await cfgRes.json()) as AdminConfigPayload & { error?: string };
      const dashData = (await dashRes.json()) as DashboardPayload & { error?: string };

      if (!dashRes.ok) {
        setErrorMsg(dashData.error || 'Admin access denied');
        setDashboard(null);
      } else {
        setDashboard(dashData);
      }

      if (cfgRes.ok) {
        setConfig(cfgData);
        setHongniuDomain(cfgData.streamDomains?.hongniu || 'https://hn.bfvvs.com');
      }
    } catch {
      setErrorMsg('Unable to reach admin endpoints');
    } finally {
      setLoading(false);
    }
  }, [adminToken, catDiagnostic, catPage, catSearch, catSource, catType]);

  const handleAdminSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!loginEmail.trim() || !loginPassword) {
      setAuthError('Enter email and password.');
      return;
    }
    if (!passwordConfigured) {
      if (loginPassword.length < 6) {
        setAuthError('Password must be at least 6 characters.');
        return;
      }
      if (loginPassword !== confirmPassword) {
        setAuthError('Passwords do not match.');
        return;
      }
    }

    setAuthSubmitting(true);
    try {
      const endpoint = passwordConfigured ? '/api/admin/auth/login' : '/api/admin/auth/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        error?: string;
        needsSetup?: boolean;
      };
      if (!res.ok || !data.token) {
        if (data.needsSetup) setPasswordConfigured(false);
        setAuthError(data.error || 'Invalid credentials.');
        return;
      }
      setPasswordConfigured(true);
      setAdminToken(data.token);
      setLoginPassword('');
      setConfirmPassword('');
    } catch {
      setAuthError('Unable to reach authentication server.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleAdminSignOut = () => {
    setAdminToken(null);
    setConfig(null);
    setDashboard(null);
    setLoginPassword('');
    setConfirmPassword('');
    setStatusMsg(null);
    setErrorMsg(null);
  };

  useEffect(() => {
    loadAllAdminData();
  }, [loadAllAdminData]);

  const callAdminPost = async <T,>(
    url: string,
    body: Record<string, unknown>,
    actionName: string,
    successText: string
  ): Promise<T | null> => {
    if (!adminToken) return null;
    setBusyAction(actionName);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        setAdminToken(null);
        setConfig(null);
        setDashboard(null);
        setAuthError('Session expired. Sign in again.');
        return null;
      }
      const data = (await res.json()) as T & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Admin request failed');
        return null;
      }
      setStatusMsg(successText);
      await loadAllAdminData();
      await onCatalogUpdated();
      return data;
    } catch {
      setErrorMsg('Network error running admin action');
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const openEditDrawer = (item: MediaItem) => {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditSynopsis(item.synopsisEn || '');
    setEditContentType(item.contentType || (item.kind === 'series' ? 'series' : 'movie'));
    setEditTmdbId(item.tmdbId ? String(item.tmdbId) : '');
    setEditAspect(item.videoAspectRatio || 'auto');
    setEditVisibility(item.visibility || 'public');
    setEditRightsVerified(Boolean(item.rightsVerified));
    setEditReviewStatus(item.explicitContentReviewStatus || 'approved');
    setEditAdConfig(
      item.adConfig || {
        hasEmbeddedAd: false,
        adDurationSeconds: 330,
        skipWindowSeconds: 60,
        skipTargetSeconds: 330,
      }
    );
  };

  const handleSaveItemOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const ok = await callAdminPost(
      '/api/admin/item/override',
      {
        id: editingItem.id,
        title: editTitle.trim(),
        synopsisEn: editSynopsis.trim(),
        contentType: editContentType,
        tmdbId: editTmdbId.trim() ? Number(editTmdbId.trim()) : null,
        videoAspectRatio: editAspect,
        visibility: editVisibility,
        rightsVerified: editRightsVerified,
        explicitContentReviewStatus: editReviewStatus,
        adConfig: editAdConfig,
      },
      'override',
      `Saved metadata & Skip-Ad rules for "${editTitle.trim() || editingItem.title}"`
    );
    if (ok) setEditingItem(null);
  };

  const handleUpdateDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = hongniuDomain.trim().replace(/\/+$/, '');
    if (!clean.startsWith('https://') && !clean.startsWith('http://')) {
      setErrorMsg('Enter a valid URL starting with https://');
      return;
    }
    await callAdminPost(
      '/api/admin/config',
      {
        streamDomains: {
          ...(config?.streamDomains || {}),
          hongniu: clean,
        },
      },
      'domain',
      `Updated stream domain base to ${clean}`
    );
  };

  const handleAddMovie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !streamUrl.trim()) {
      setErrorMsg('Title and Streaming URL are required');
      return;
    }

    let derivedDomainKey: string | undefined;
    let derivedStreamPath: string | undefined;
    if (useHongniuLock) {
      try {
        const parsed = new URL(streamUrl.trim());
        derivedDomainKey = 'hongniu';
        derivedStreamPath = `${parsed.pathname}${parsed.search}`;
      } catch {
        // Keep direct URL
      }
    }

    const tmdbMatch = refUrl.match(/themoviedb\.org\/(?:movie|tv)\/(\d+)/i);
    const imdbMatch = refUrl.match(/(tt\d{5,})/i);
    const parsedNum = Number(movieNumber);
    const orderNum = Number.isFinite(parsedNum) && parsedNum > 0 ? parsedNum : undefined;
    const isSw = langCode === 'sw';
    const langObj = ADMIN_LANGUAGE_CODES.find((l) => l.code === langCode);

    const newEntry: CustomMovieDraft = {
      id: `adm-${Date.now().toString(36)}`,
      number: orderNum,
      order: orderNum,
      title: title.trim(),
      streamUrl: streamUrl.trim(),
      streamDomainKey: derivedDomainKey,
      streamPath: derivedStreamPath,
      tmdbUrl: refUrl.includes('themoviedb.org') ? refUrl.trim() : undefined,
      imdbUrl: refUrl.includes('imdb.com') ? refUrl.trim() : undefined,
      tmdbId: tmdbMatch ? Number(tmdbMatch[1]) : undefined,
      imdbId: imdbMatch ? imdbMatch[1] : undefined,
      genre,
      country: country.trim() || 'USA',
      year: Number(year) || new Date().getFullYear(),
      lang: langCode,
      language: langObj ? langObj.label.split(' (')[0] : 'English',
      swahiliNarrated: isSw,
      posterImage: posterImage.trim() || undefined,
    };

    const nextList = [newEntry, ...(config?.customMovies || [])];
    const ok = await callAdminPost(
      '/api/admin/config',
      { customMovies: nextList },
      'publish',
      `Published "${newEntry.title}" to NeliPlay catalog`
    );
    if (ok) {
      if (orderNum) setMovieNumber(String(orderNum + 1));
      setTitle('');
      setStreamUrl('');
      setRefUrl('');
      setPosterImage('');
    }
  };

  const handleDeleteCustomMovie = async (id: string) => {
    const nextList = (config?.customMovies || []).filter((m) => m.id !== id);
    await callAdminPost(
      '/api/admin/config',
      { customMovies: nextList },
      'delete-custom',
      'Removed custom title'
    );
  };

  const syncState = dashboard?.syncState;
  const counts = dashboard?.counts;
  const tStats = dashboard?.translationStats;

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview & Analytics', icon: <Activity className="h-4 w-4" /> },
    { id: 'catalogue', label: 'Catalogue & Skip-Ad', icon: <Film className="h-4 w-4" /> },
    { id: 'hongniu', label: 'Hongniu API & Sync', icon: <Database className="h-4 w-4" /> },
    { id: 'translation', label: 'Gemini & TMDB', icon: <Languages className="h-4 w-4" /> },
    { id: 'publish', label: 'Publish & Domains', icon: <Plus className="h-4 w-4" /> },
    { id: 'android', label: 'Android Schema', icon: <Smartphone className="h-4 w-4" /> },
  ];

  const androidEndpointUrl = `${window.location.origin}/api/v1/android/catalog`;

  return (
    <section className="mx-auto max-w-6xl px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-16 space-y-6 select-text">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackHome}
            className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#16161C] hover:bg-[#1F1F28] border border-white/10 text-white transition-colors"
            aria-label="Back to site"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white">
              NeliPlay Admin Console
            </h1>
            <p className="text-xs text-zinc-400">
              Hongniu API ingestion, Gemini translation, metadata &amp; per-movie Skip-Ad control
            </p>
          </div>
        </div>

        {isAuthorizedAdmin && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAllAdminData}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-[#16161C] hover:bg-[#1E1E28] border border-white/10 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleAdminSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/10 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-colors"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </div>

      {authChecking ? (
        <div className="rounded-xl border border-white/10 bg-[#121218] p-8 text-center text-sm text-zinc-400">
          Checking session...
        </div>
      ) : !isAuthorizedAdmin ? (
        <form
          onSubmit={handleAdminSignIn}
          className="mx-auto max-w-md rounded-xl border border-white/10 bg-[#121218] p-6 sm:p-8 space-y-5 shadow-2xl"
        >
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F41E83]/15 text-[#F41E83]">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              {passwordConfigured ? 'Admin Sign In' : 'Initial Admin Setup'}
            </h2>
            <p className="text-xs text-zinc-400">
              {passwordConfigured
                ? 'Sign in with your administrator email and password.'
                : 'Set your initial administrator password to lock and activate this console.'}
            </p>
          </div>

          {authError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-200 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          <div className="space-y-3.5">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-zinc-300">Email</span>
              <input
                type="email"
                required
                autoComplete="username"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="Enter email"
                className="w-full rounded-lg border border-white/12 bg-[#181822] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-zinc-300">Password</span>
              <div className="relative">
                <input
                  type={showLoginPassword ? 'text' : 'password'}
                  required
                  autoComplete={passwordConfigured ? 'current-password' : 'new-password'}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-lg border border-white/12 bg-[#181822] px-3.5 py-2.5 pr-10 text-sm text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((prev) => !prev)}
                  aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-1"
                >
                  {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            {!passwordConfigured && (
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-zinc-300">Confirm Password</span>
                <input
                  type={showLoginPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full rounded-lg border border-white/12 bg-[#181822] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={authSubmitting}
            className="w-full rounded-lg bg-[#F41E83] hover:bg-[#dc1775] disabled:opacity-50 px-5 py-2.5 text-sm font-bold text-white transition-colors"
          >
            {authSubmitting
              ? 'Verifying...'
              : passwordConfigured
              ? 'Sign In'
              : 'Save Credentials & Sign In'}
          </button>
        </form>
      ) : loading && !dashboard ? (
        <div className="rounded-xl border border-white/10 bg-[#121218] p-8 text-center text-sm text-zinc-400">
          Loading admin console...
        </div>
      ) : errorMsg && !dashboard ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 space-y-2">
          <p className="font-display text-base font-bold text-rose-300">Access Restricted</p>
          <p className="text-xs sm:text-sm text-zinc-300">{errorMsg}</p>
        </div>
      ) : (
        <div className="space-y-6">
          {statusMsg && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs sm:text-sm font-medium text-emerald-200 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs sm:text-sm font-medium text-rose-200 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Multi-Tab Navigation */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 border-b border-white/10">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-t-lg px-4 py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#F41E83] text-white'
                      : 'bg-[#14141C] text-zinc-300 hover:bg-[#1C1C26] hover:text-white'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: Overview & Genuine Analytics */}
          {activeTab === 'overview' && dashboard && counts && syncState && tStats && (
            <div className="space-y-6">
              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-3">
                <span>
                  Legacy raw <code className="text-white">movie.json</code> is disconnected. All{' '}
                  <strong>{counts.swahiliNarrated}</strong> embedded Swahili Narrated records
                  remain intact and protected alongside Hongniu API records.
                </span>
              </div>

              {/* Catalog Counts */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                {[
                  { label: 'Total Titles', val: counts.total, tone: 'text-white' },
                  { label: 'Movies', val: counts.movies, tone: 'text-sky-300' },
                  { label: 'Series', val: counts.series, tone: 'text-purple-300' },
                  { label: 'Short Dramas', val: counts.shortDramas, tone: 'text-[#FF7A1A]' },
                  { label: 'Anime', val: counts.anime, tone: 'text-emerald-300' },
                  { label: 'Swahili Narrated', val: counts.swahiliNarrated, tone: 'text-[#F41E83]' },
                  { label: 'Total Episodes', val: counts.totalEpisodes, tone: 'text-zinc-200' },
                ].map((c) => (
                  <div
                    key={c.label}
                    className="rounded-xl border border-white/8 bg-[#12121A] p-4"
                  >
                    <p className="text-[11px] text-zinc-400">{c.label}</p>
                    <p className={`mt-1 font-display text-2xl font-extrabold font-mono-tabular ${c.tone}`}>
                      {c.val.toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>

              {/* Genuine Telemetry & Diagnostics */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-sm sm:text-base font-bold text-white">
                      Google Analytics 4 &amp; Live Visitors
                    </h2>
                    <a
                      href="https://analytics.google.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition-colors"
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>
                        GA4 {dashboard.telemetry.gaMeasurementId || 'G-TQ78YJDMHW'}
                      </span>
                    </a>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Real website visitors, page views, and playback counts recorded across active sessions and synced with GA4.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                    <div className="rounded-lg bg-[#181822] p-3">
                      <p className="text-[11px] text-zinc-400">Active Users (15m)</p>
                      <p className="mt-1 font-display text-xl font-bold text-emerald-300 font-mono-tabular">
                        {dashboard.telemetry.activeVisitors15m ?? 0}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#181822] p-3">
                      <p className="text-[11px] text-zinc-400">Visitors (24h)</p>
                      <p className="mt-1 font-display text-xl font-bold text-sky-300 font-mono-tabular">
                        {dashboard.telemetry.activeVisitors24h ?? 0}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#181822] p-3">
                      <p className="text-[11px] text-zinc-400">Unique Visitors</p>
                      <p className="mt-1 font-display text-xl font-bold text-white font-mono-tabular">
                        {dashboard.telemetry.uniqueVisitors ?? 0}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#181822] p-3">
                      <p className="text-[11px] text-zinc-400">Page Views</p>
                      <p className="mt-1 font-display text-xl font-bold text-white font-mono-tabular">
                        {dashboard.telemetry.totalPageViews ?? 0}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#181822] p-3">
                      <p className="text-[11px] text-zinc-400">Measured Plays</p>
                      <p className="mt-1 font-display text-xl font-bold text-[#F41E83] font-mono-tabular">
                        {dashboard.telemetry.totalPlays}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#181822] p-3">
                      <p className="text-[11px] text-zinc-400">Errors (Play / DL)</p>
                      <p className="mt-1 font-display text-xl font-bold text-amber-300 font-mono-tabular">
                        {dashboard.telemetry.playbackErrors} / {dashboard.telemetry.downloadErrors}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-3">
                  <h2 className="font-display text-sm sm:text-base font-bold text-white">
                    Catalogue Quality Diagnostics
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Quick filters in Catalogue tab let you review duplicates, incomplete metadata, or Skip-Ad items.
                  </p>
                  <div className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-2.5 sm:gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCatDiagnostic('duplicates');
                        setCatPage(1);
                        setActiveTab('catalogue');
                      }}
                      className="rounded-lg bg-[#181822] hover:bg-[#222230] p-3 text-left transition-colors"
                    >
                      <p className="text-[11px] text-zinc-400">Duplicates</p>
                      <p className="mt-1 font-display text-xl font-bold text-white font-mono-tabular">
                        {dashboard.diagnostics.duplicateCount}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCatDiagnostic('incomplete');
                        setCatPage(1);
                        setActiveTab('catalogue');
                      }}
                      className="rounded-lg bg-[#181822] hover:bg-[#222230] p-3 text-left transition-colors"
                    >
                      <p className="text-[11px] text-zinc-400">Needs Metadata</p>
                      <p className="mt-1 font-display text-xl font-bold text-amber-300 font-mono-tabular">
                        {dashboard.diagnostics.incompleteCount}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCatDiagnostic('embedded_ad');
                        setCatPage(1);
                        setActiveTab('catalogue');
                      }}
                      className="rounded-lg bg-[#181822] hover:bg-[#222230] p-3 text-left transition-colors"
                    >
                      <p className="text-[11px] text-zinc-400">Skip-Ad Active</p>
                      <p className="mt-1 font-display text-xl font-bold text-[#F41E83] font-mono-tabular">
                        {dashboard.diagnostics.embeddedAdCount}
                      </p>
                    </button>
                  </div>
                </div>
              </div>

              {/* Most Watched Content & Top Visited Pages */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-[#F41E83]" />
                    <h2 className="font-display text-sm sm:text-base font-bold text-white">
                      Most Watched Content
                    </h2>
                  </div>
                  {dashboard.telemetry.mostWatched && dashboard.telemetry.mostWatched.length > 0 ? (
                    <div className="divide-y divide-white/8">
                      {dashboard.telemetry.mostWatched.map((entry, idx) => (
                        <div
                          key={entry.mediaId}
                          className="flex items-center justify-between gap-3 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-5 text-center font-mono-tabular font-bold text-zinc-400">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-white">{entry.title}</p>
                              <p className="text-[11px] text-zinc-400 uppercase">
                                {entry.kind}
                                {entry.year ? ` · ${entry.year}` : ''}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-md bg-[#F41E83]/15 px-2.5 py-1 font-mono-tabular font-bold text-[#F41E83]">
                            {entry.plays} plays
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400">
                      No plays recorded yet. Plays will rank here automatically as visitors watch titles.
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Globe className="h-4 w-4 text-sky-400" />
                    <h2 className="font-display text-sm sm:text-base font-bold text-white">
                      Most Visited Pages
                    </h2>
                  </div>
                  {dashboard.telemetry.topPages && dashboard.telemetry.topPages.length > 0 ? (
                    <div className="divide-y divide-white/8">
                      {dashboard.telemetry.topPages.map((pg) => (
                        <div
                          key={pg.path}
                          className="flex items-center justify-between gap-3 py-2.5 text-xs"
                        >
                          <span className="truncate font-mono text-zinc-200">{pg.path}</span>
                          <span className="shrink-0 rounded-md bg-white/8 px-2.5 py-1 font-mono-tabular font-semibold text-white">
                            {pg.views} views
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400">
                      Page visits appear here as users browse Home, Movies, Series, Live TV, and Watch pages.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Catalogue, Metadata & Skip-Ad Manager */}
          {activeTab === 'catalogue' && dashboard && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 rounded-xl border border-white/10 bg-[#12121A] p-4">
                <div className="relative lg:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
                  <input
                    type="search"
                    value={catSearch}
                    onChange={(e) => {
                      setCatSearch(e.target.value);
                      setCatPage(1);
                    }}
                    placeholder="Search English/Chinese title, ID, Watch ID..."
                    className="w-full rounded-lg border border-white/12 bg-[#0B0B10] py-2 pl-9 pr-3 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
                  />
                </div>

                <select
                  value={catType}
                  onChange={(e) => {
                    setCatType(e.target.value);
                    setCatPage(1);
                  }}
                  className="rounded-lg border border-white/12 bg-[#0B0B10] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
                >
                  <option value="all">All Types</option>
                  <option value="movie">Movies</option>
                  <option value="series">Series</option>
                  <option value="short_drama">Short Dramas</option>
                  <option value="anime">Anime</option>
                </select>

                <select
                  value={catSource}
                  onChange={(e) => {
                    setCatSource(e.target.value);
                    setCatPage(1);
                  }}
                  className="rounded-lg border border-white/12 bg-[#0B0B10] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
                >
                  <option value="all">All Sources</option>
                  <option value="swahili">Swahili Narrated</option>
                  <option value="hongniu">Hongniu API</option>
                  <option value="custom">Custom / Core</option>
                </select>

                <select
                  value={catDiagnostic}
                  onChange={(e) => {
                    setCatDiagnostic(e.target.value);
                    setCatPage(1);
                  }}
                  className="rounded-lg border border-white/12 bg-[#0B0B10] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
                >
                  <option value="all">All Records</option>
                  <option value="incomplete">Incomplete / Untranslated</option>
                  <option value="duplicates">Potential Duplicates</option>
                  <option value="embedded_ad">Skip-Ad Enabled</option>
                  <option value="manual_review">
                    Manual Review ({dashboard.diagnostics.manualReviewCount || 0})
                  </option>
                  <option value="excluded">
                    Excluded / Explicit ({dashboard.diagnostics.excludedCount || 0})
                  </option>
                </select>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#12121A] overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-white/8 text-xs text-zinc-400">
                  <span>
                    Showing page {dashboard.items.page} of {dashboard.items.totalPages} (
                    {dashboard.items.total.toLocaleString()} matches)
                  </span>
                </div>

                <div className="divide-y divide-white/6">
                  {dashboard.items.list.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 hover:bg-white/[0.02]"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {item.image ? (
                          <img
                            src={item.image}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="h-16 w-11 rounded object-cover bg-[#181822] shrink-0"
                          />
                        ) : (
                          <div className="h-16 w-11 rounded bg-[#181822] shrink-0" />
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-display text-sm font-bold text-white truncate">
                              {item.title}
                            </span>
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-200">
                              {item.contentType || item.kind}
                            </span>
                            {item.swahiliNarrated && (
                              <span className="rounded bg-[#F41E83]/20 border border-[#F41E83]/40 px-1.5 py-0.5 text-[10px] font-bold text-[#F41E83]">
                                Swahili Narrated
                              </span>
                            )}
                            {item.adConfig?.hasEmbeddedAd && (
                              <span className="rounded bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                Skip Ad → {Math.round((item.adConfig.skipTargetSeconds || 330) / 60)}:
                                {String((item.adConfig.skipTargetSeconds || 330) % 60).padStart(2, '0')}
                              </span>
                            )}
                            {item.visibility === 'hidden' && (
                              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                                Hidden
                              </span>
                            )}
                          </div>
                          {item.originalTitle && item.originalTitle !== item.title && (
                            <p className="text-[11px] text-zinc-400 truncate">
                              Original: {item.originalTitle}
                            </p>
                          )}
                          <p className="text-[11px] font-mono-tabular text-zinc-500">
                            {item.contentId} · {item.year} · {item.country} ·{' '}
                            {item.episodes?.length ? `${item.episodes.length} Ep` : 'Single Video'} ·{' '}
                            Aspect: {item.videoAspectRatio || 'auto'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditDrawer(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D1D28] hover:bg-[#F41E83] border border-white/10 px-3 py-2 text-xs font-semibold text-white transition-colors"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit / Skip-Ad</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {dashboard.items.totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-white/8 px-4 py-3">
                    <button
                      type="button"
                      disabled={catPage <= 1}
                      onClick={() => setCatPage((p) => Math.max(1, p - 1))}
                      className="rounded-md bg-white/10 hover:bg-white/15 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Previous
                    </button>
                    <span className="text-xs font-mono-tabular text-zinc-400">
                      Page {catPage} / {dashboard.items.totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={catPage >= dashboard.items.totalPages}
                      onClick={() => setCatPage((p) => p + 1)}
                      className="rounded-md bg-white/10 hover:bg-white/15 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Hongniu API Health, Failover & Pagination Sync */}
          {activeTab === 'hongniu' && syncState && (
            <div className="space-y-6">
              <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-white">
                      Hongniu API Endpoint &amp; Sync Controls
                    </h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Active Endpoint:{' '}
                      <code className="text-emerald-300">{syncState.activeEndpoint}</code>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-2 rounded-lg bg-[#1A1A24] border border-white/10 px-3 py-2 text-xs text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncState.scheduledSyncEnabled}
                        onChange={(e) =>
                          callAdminPost(
                            '/api/admin/hongniu/sync',
                            { scheduledSyncEnabled: e.target.checked },
                            'schedule',
                            `6-hour scheduled Hongniu sync ${
                              e.target.checked ? 'enabled' : 'paused'
                            }`
                          )
                        }
                        className="accent-[#F41E83]"
                      />
                      <span>6h Scheduled Sync</span>
                    </label>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        callAdminPost(
                          '/api/admin/hongniu/health-check',
                          {},
                          'health',
                          'Completed live Hongniu domain health check'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3.5 py-2 text-xs font-bold text-white"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${busyAction === 'health' ? 'animate-spin' : ''}`}
                      />
                      <span>Run Health Check</span>
                    </button>
                  </div>
                </div>

                {/* Progress stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg bg-[#181822] p-3">
                    <p className="text-[11px] text-zinc-400">Remote Catalogue Size</p>
                    <p className="mt-1 font-display text-xl font-bold text-white font-mono-tabular">
                      {syncState.totalRemoteRecords.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#181822] p-3">
                    <p className="text-[11px] text-zinc-400">Page Progress</p>
                    <p className="mt-1 font-display text-xl font-bold text-sky-300 font-mono-tabular">
                      {syncState.lastProcessedPage} / {syncState.totalRemotePages}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#181822] p-3">
                    <p className="text-[11px] text-zinc-400">Local Imported Count</p>
                    <p className="mt-1 font-display text-xl font-bold text-emerald-300 font-mono-tabular">
                      {syncState.importedCount.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#181822] p-3">
                    <p className="text-[11px] text-zinc-400">Failed Pages</p>
                    <p className="mt-1 font-display text-xl font-bold text-amber-300 font-mono-tabular">
                      {syncState.failedPages.length}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      callAdminPost(
                        '/api/admin/hongniu/sync',
                        { mode: 'bootstrap', maxPages: 6 },
                        'sync-bootstrap',
                        'Bootstrapped latest Hongniu pages into catalog'
                      )
                    }
                    className="rounded-lg bg-[#F41E83] hover:bg-[#dc1775] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white"
                  >
                    Sync Latest (6 Pages)
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      callAdminPost(
                        '/api/admin/hongniu/sync',
                        { mode: 'incremental', maxPages: 12, hours: 24 },
                        'sync-inc',
                        'Completed 24h incremental Hongniu sync'
                      )
                    }
                    className="rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white"
                  >
                    Incremental Sync (24h)
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      callAdminPost(
                        '/api/admin/hongniu/sync',
                        { mode: 'full', maxPages: 15 },
                        'sync-full',
                        'Imported next 15 paginated Hongniu pages'
                      )
                    }
                    className="rounded-lg bg-[#FF7A1A] hover:bg-[#e5680e] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white"
                  >
                    Sync Next 15 Pages (Full Index)
                  </button>
                  {syncState.failedPages.length > 0 && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        callAdminPost(
                          '/api/admin/hongniu/sync',
                          { mode: 'retry_failed', maxPages: 15 },
                          'sync-retry',
                          'Retried failed Hongniu pages'
                        )
                      }
                      className="rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-4 py-2 text-xs font-bold text-amber-200"
                    >
                      Retry Failed Pages ({syncState.failedPages.length})
                    </button>
                  )}
                </div>

                {/* Candidate Domain Table */}
                <div className="space-y-2 pt-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Hongniu Source Domain Health Matrix
                  </h3>
                  <div className="divide-y divide-white/6 rounded-lg border border-white/8 bg-[#0E0E14]">
                    {syncState.domains.map((dom) => (
                      <div
                        key={dom.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-white">
                            {dom.label}{' '}
                            {dom.id === syncState.activeDomainId && (
                              <span className="ml-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                                ACTIVE
                              </span>
                            )}
                          </p>
                          <p className="font-mono-tabular text-[11px] text-zinc-400 break-all">
                            {dom.apiEndpoint}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          {dom.lastLatencyMs !== null && (
                            <span className="font-mono-tabular text-zinc-400">
                              {dom.lastLatencyMs}ms
                            </span>
                          )}
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              dom.status === 'healthy'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : dom.status === 'unsupported'
                                ? 'bg-zinc-500/20 text-zinc-400'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {dom.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Sync Logs */}
                {syncState.logs.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                      Recent Sync Logs
                    </h3>
                    <div className="max-h-48 overflow-y-auto rounded-lg border border-white/8 bg-[#0B0B10] divide-y divide-white/5 text-xs">
                      {syncState.logs.map((log, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className="text-zinc-300">{log.message}</span>
                          <span className="font-mono-tabular text-[11px] text-zinc-500 shrink-0">
                            {new Date(log.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: Gemini Auto-Translation & Validated TMDB */}
          {activeTab === 'translation' && dashboard && tStats && (
            <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#F41E83]" />
                    <span>Gemini 4 Hydrogen Translation &amp; TMDB Pipeline</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Server-side translation caches English titles permanently and keeps original
                    Chinese titles stored safely. TMDB key configured:{' '}
                    <strong className={dashboard.tmdbConfigured ? 'text-emerald-300' : 'text-amber-300'}>
                      {dashboard.tmdbConfigured ? 'Yes' : 'Not set (TMDB_API_KEY missing)'}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      callAdminPost(
                        '/api/admin/translate/run',
                        { limit: 35, retryFailed: false },
                        'translate',
                        'Executed Gemini English translation batch & updated cache'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#dc1775] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white"
                  >
                    <Languages className="h-3.5 w-3.5" />
                    <span>Translate Next 35 Items</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      callAdminPost(
                        '/api/admin/translate/run',
                        { limit: 35, retryFailed: true },
                        'translate-retry',
                        'Retried failed translations with Gemini'
                      )
                    }
                    className="rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white"
                  >
                    Retry Failed ({tStats.failed})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="rounded-lg bg-[#181822] p-3">
                  <p className="text-[11px] text-zinc-400">Hongniu Records</p>
                  <p className="mt-1 font-display text-xl font-bold text-white font-mono-tabular">
                    {tStats.totalHongniu}
                  </p>
                </div>
                <div className="rounded-lg bg-[#181822] p-3">
                  <p className="text-[11px] text-zinc-400">Translated (EN)</p>
                  <p className="mt-1 font-display text-xl font-bold text-emerald-300 font-mono-tabular">
                    {tStats.translated}
                  </p>
                </div>
                <div className="rounded-lg bg-[#181822] p-3">
                  <p className="text-[11px] text-zinc-400">Pending Queue</p>
                  <p className="mt-1 font-display text-xl font-bold text-amber-300 font-mono-tabular">
                    {tStats.pending}
                  </p>
                </div>
                <div className="rounded-lg bg-[#181822] p-3">
                  <p className="text-[11px] text-zinc-400">Failed</p>
                  <p className="mt-1 font-display text-xl font-bold text-rose-300 font-mono-tabular">
                    {tStats.failed}
                  </p>
                </div>
                <div className="rounded-lg bg-[#181822] p-3">
                  <p className="text-[11px] text-zinc-400">TMDB Matched</p>
                  <p className="mt-1 font-display text-xl font-bold text-sky-300 font-mono-tabular">
                    {tStats.tmdbMatched}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: Stream Domains & Custom Movie Publishing */}
          {activeTab === 'publish' && (
            <div className="space-y-6">
              <form
                onSubmit={handleUpdateDomain}
                className="rounded-xl border border-white/10 bg-[#121218] p-5 sm:p-6 space-y-4"
              >
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <Globe className="h-4 w-4 text-[#FF7A1A]" />
                    <span>CDN Stream Domain-Lock Switcher</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Swaps only the CDN base domain for domain-locked titles without altering their
                    play paths or IDs.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="url"
                    value={hongniuDomain}
                    onChange={(e) => setHongniuDomain(e.target.value)}
                    placeholder="https://hn.bfvvs.com"
                    required
                    className="flex-1 rounded-lg border border-white/15 bg-[#0B0B10] px-3.5 py-2.5 text-sm font-mono-tabular text-white focus:border-[#F41E83] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF7A1A] hover:bg-[#e5680e] disabled:opacity-60 px-5 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>Update CDN Domain</span>
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleAddMovie}
                className="rounded-xl border border-white/10 bg-[#121218] p-5 sm:p-6 space-y-4"
              >
                <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Plus className="h-4 w-4 text-emerald-400" />
                  <span>Publish Custom Title</span>
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">
                      Title *
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      required
                      className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">
                      Streaming URL (.m3u8 / .mp4) *
                    </label>
                    <input
                      type="url"
                      value={streamUrl}
                      onChange={(e) => setStreamUrl(e.target.value)}
                      required
                      className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm font-mono-tabular text-white focus:border-[#F41E83] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">
                      TMDB / IMDb Link
                    </label>
                    <input
                      type="url"
                      value={refUrl}
                      onChange={(e) => setRefUrl(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">
                      Poster URL
                    </label>
                    <input
                      type="url"
                      value={posterImage}
                      onChange={(e) => setPosterImage(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <input
                    type="number"
                    min={1}
                    value={movieNumber}
                    onChange={(e) => setMovieNumber(e.target.value)}
                    aria-label="Order"
                    className="rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm font-mono-tabular text-white"
                  />
                  <select
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    aria-label="Genre"
                    className="rounded-lg border border-white/15 bg-[#0B0B10] px-2.5 py-2 text-sm text-white"
                  >
                    {MAIN_GENRES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    aria-label="Country"
                    className="rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm text-white"
                  />
                  <input
                    type="number"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    aria-label="Year"
                    className="rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm font-mono-tabular text-white"
                  />
                  <select
                    value={langCode}
                    onChange={(e) => setLangCode(e.target.value)}
                    aria-label="Language"
                    className="rounded-lg border border-white/15 bg-[#0B0B10] px-2.5 py-2 text-sm text-white"
                  >
                    {ADMIN_LANGUAGE_CODES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useHongniuLock}
                      onChange={(e) => setUseHongniuLock(e.target.checked)}
                      className="accent-[#FF7A1A]"
                    />
                    <span>Domain-lock via Hongniu key</span>
                  </label>
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-2 rounded-lg bg-white hover:bg-zinc-200 text-[#0A0A0F] font-bold px-5 py-2.5 text-xs sm:text-sm"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Publish Title</span>
                  </button>
                </div>
              </form>

              {config && config.customMovies.length > 0 && (
                <div className="rounded-xl border border-white/10 bg-[#121218] p-5 space-y-3">
                  <h3 className="font-display text-sm sm:text-base font-bold text-white">
                    Custom Published Titles ({config.customMovies.length})
                  </h3>
                  <div className="space-y-2">
                    {config.customMovies.map((cm) => (
                      <div
                        key={cm.id}
                        className="flex items-center justify-between gap-3 rounded-lg bg-[#0B0B10] border border-white/8 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {cm.title} ({cm.year} · {cm.genre} · {cm.country})
                          </p>
                          <p className="text-[11px] font-mono-tabular text-zinc-500 truncate">
                            {cm.streamUrl}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomMovie(cm.id)}
                          aria-label={`Remove ${cm.title}`}
                          className="rounded-md p-2 text-zinc-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: Shared Android Compatible Schema */}
          {activeTab === 'android' && (
            <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <Smartphone className="h-4 w-4 text-[#F41E83]" />
                    <span>Unified Web &amp; Android Catalog Endpoint</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Identical content types, orientation metadata, per-movie Skip-Ad configuration,
                    and translated fields shared between web and Android.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(androidEndpointUrl);
                    setCopiedEndpoint(true);
                    window.setTimeout(() => setCopiedEndpoint(false), 1800);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3.5 py-2 text-xs font-semibold text-white"
                >
                  {copiedEndpoint ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedEndpoint ? 'Copied' : 'Copy Endpoint URL'}</span>
                </button>
              </div>

              <div className="rounded-lg border border-white/8 bg-[#09090E] p-3.5 font-mono-tabular text-xs text-emerald-300 overflow-x-auto">
                GET {androidEndpointUrl}?page=1&amp;limit=40&amp;contentType=all
              </div>

              <pre className="rounded-lg border border-white/8 bg-[#09090E] p-4 text-[11px] font-mono-tabular text-zinc-300 overflow-x-auto">
{`{
  "schemaVersion": "1.0",
  "platform": "neliplay-shared",
  "counts": { "total": ..., "movies": ..., "series": ..., "anime": ..., "shortDramas": ..., "swahiliNarrated": ... },
  "items": [
    {
      "id": "...",
      "contentType": "movie | series | anime | short_drama",
      "title": "English Title",
      "originalTitle": "Chinese Title (optional)",
      "videoAspectRatio": "16:9 | 9:16 | auto",
      "adConfig": { "hasEmbeddedAd": false, "adDurationSeconds": 330, "skipWindowSeconds": 60, "skipTargetSeconds": 330 },
      "swahiliNarrated": true,
      "streamUrl": "https://...",
      "episodes": [...]
    }
  ]
}`}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Per-Item Metadata & Skip-Ad Edit Modal */}
      {editingItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        >
          <form
            onSubmit={handleSaveItemOverride}
            className="w-full max-w-xl rounded-2xl border border-white/15 bg-[#12121A] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#F41E83]">
                  Edit Metadata &amp; Skip-Ad
                </p>
                <h2 className="font-display text-lg font-extrabold text-white truncate">
                  {editingItem.title}
                </h2>
                <p className="text-[11px] font-mono-tabular text-zinc-400">
                  {editingItem.id} · {editingItem.contentId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-lg bg-white/10 p-2 text-zinc-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Display Title (English)
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#0A0A0F] px-3 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Synopsis (English)
                </label>
                <textarea
                  rows={3}
                  value={editSynopsis}
                  onChange={(e) => setEditSynopsis(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#0A0A0F] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1">Category</label>
                  <select
                    value={editContentType}
                    onChange={(e) => setEditContentType(e.target.value as ContentCategory)}
                    className="w-full rounded-lg border border-white/15 bg-[#0A0A0F] px-2.5 py-2 text-xs sm:text-sm text-white"
                  >
                    <option value="movie">Movie</option>
                    <option value="series">Series</option>
                    <option value="short_drama">Short Drama</option>
                    <option value="anime">Anime</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1">Aspect Ratio</label>
                  <select
                    value={editAspect}
                    onChange={(e) => setEditAspect(e.target.value as 'auto' | '16:9' | '9:16')}
                    className="w-full rounded-lg border border-white/15 bg-[#0A0A0F] px-2.5 py-2 text-xs sm:text-sm text-white"
                  >
                    <option value="auto">Auto Detect</option>
                    <option value="16:9">16:9 Widescreen</option>
                    <option value="9:16">9:16 Vertical</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1">TMDB ID</label>
                  <input
                    type="number"
                    value={editTmdbId}
                    onChange={(e) => setEditTmdbId(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-white/15 bg-[#0A0A0F] px-3 py-2 text-sm font-mono-tabular text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setEditVisibility((v) => (v === 'public' ? 'hidden' : 'public'))
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold border ${
                    editVisibility === 'public'
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-400/35 text-rose-300'
                  }`}
                >
                  {editVisibility === 'public' ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" />
                  )}
                  <span>Visibility: {editVisibility}</span>
                </button>

                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editRightsVerified}
                    onChange={(e) => setEditRightsVerified(e.target.checked)}
                    className="accent-[#F41E83]"
                  />
                  <span>Rights Verified</span>
                </label>

                <select
                  aria-label="Content Policy Status"
                  value={editReviewStatus}
                  onChange={(e) =>
                    setEditReviewStatus(e.target.value as 'approved' | 'manual_review' | 'rejected')
                  }
                  className="rounded-lg border border-white/15 bg-[#0A0A0F] px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="approved">Policy: Approved (Eligible)</option>
                  <option value="manual_review">Policy: Manual Review</option>
                  <option value="rejected">Policy: Excluded (Explicit)</option>
                </select>
              </div>

              {/* Per-Movie Embedded Ad Skip Configuration */}
              <div className="rounded-xl border border-white/10 bg-[#181822] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-white">Per-Title Embedded Intro Ad Skip</p>
                    <p className="text-[11px] text-zinc-400">
                      Only enable if THIS specific stream actually contains an embedded intro ad.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={editAdConfig.hasEmbeddedAd}
                    onChange={(e) =>
                      setEditAdConfig((prev) => ({ ...prev, hasEmbeddedAd: e.target.checked }))
                    }
                    className="h-4.5 w-4.5 accent-[#F41E83] cursor-pointer"
                  />
                </div>

                {editAdConfig.hasEmbeddedAd && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] text-zinc-300 mb-1">
                        Skip Window (sec, default 60)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={600}
                        value={editAdConfig.skipWindowSeconds}
                        onChange={(e) =>
                          setEditAdConfig((prev) => ({
                            ...prev,
                            skipWindowSeconds: Number(e.target.value) || 60,
                          }))
                        }
                        className="w-full rounded-lg border border-white/15 bg-[#0A0A0F] px-3 py-1.5 text-xs font-mono-tabular text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-300 mb-1">
                        Skip Target (sec, e.g. 330 = 05:30)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={3600}
                        value={editAdConfig.skipTargetSeconds}
                        onChange={(e) => {
                          const target = Number(e.target.value) || 330;
                          setEditAdConfig((prev) => ({
                            ...prev,
                            skipTargetSeconds: target,
                            adDurationSeconds: target,
                          }));
                        }}
                        className="w-full rounded-lg border border-white/15 bg-[#0A0A0F] px-3 py-1.5 text-xs font-mono-tabular text-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-lg bg-white/10 hover:bg-white/15 px-4 py-2 text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction === 'override'}
                className="rounded-lg bg-[#F41E83] hover:bg-[#dc1775] disabled:opacity-50 px-5 py-2 text-xs font-bold text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
