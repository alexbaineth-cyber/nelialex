import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Film,
  Globe,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { LanguageCode, MediaItem } from '../types/media';

interface CustomMovieDraft {
  id: string;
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
  language: string;
  swahiliNarrated: boolean;
  posterImage?: string;
  synopsisEn?: string;
}

interface AdminConfigPayload {
  authorized: boolean;
  adminEmail: string;
  rawMoviesUrl: string;
  streamDomains: Record<string, string>;
  customMovies: CustomMovieDraft[];
  lastRemoteSyncAt: number | null;
  remoteMovieCount: number;
  remoteSyncError: string | null;
}

interface AdminPanelViewProps {
  user: User | null;
  language: LanguageCode;
  catalog: MediaItem[];
  onSignIn: () => void;
  onBackHome: () => void;
  onCatalogUpdated: () => Promise<void> | void;
}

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
];

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  user,
  catalog,
  onSignIn,
  onBackHome,
  onCatalogUpdated,
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [config, setConfig] = useState<AdminConfigPayload | null>(null);

  const [hongniuDomain, setHongniuDomain] = useState('https://hn.bfvvs.com');
  const [rawMoviesUrl, setRawMoviesUrl] = useState('');
  const [copiedJson, setCopiedJson] = useState(false);

  // Quick Add Movie form state
  const [title, setTitle] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const [refUrl, setRefUrl] = useState('');
  const [genre, setGenre] = useState('Action');
  const [country, setCountry] = useState('USA');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [posterImage, setPosterImage] = useState('');
  const [swahiliNarrated, setSwahiliNarrated] = useState(false);
  const [useHongniuLock, setUseHongniuLock] = useState(true);

  const loadConfig = useCallback(async () => {
    if (!user) {
      setConfig(null);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/config', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = (await res.json()) as AdminConfigPayload & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Admin access denied');
        setConfig(null);
      } else {
        setConfig(data);
        setHongniuDomain(data.streamDomains?.hongniu || 'https://hn.bfvvs.com');
        setRawMoviesUrl(data.rawMoviesUrl || '');
      }
    } catch {
      setErrorMsg('Unable to reach admin endpoint');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const persistAdminUpdate = async (
    patch: {
      rawMoviesUrl?: string;
      streamDomains?: Record<string, string>;
      customMovies?: CustomMovieDraft[];
      forceSync?: boolean;
    },
    successLabel: string
  ) => {
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as AdminConfigPayload & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to save admin configuration');
      } else {
        setConfig(data);
        setHongniuDomain(data.streamDomains?.hongniu || 'https://hn.bfvvs.com');
        setRawMoviesUrl(data.rawMoviesUrl || '');
        setStatusMsg(successLabel);
        await onCatalogUpdated();
      }
    } catch {
      setErrorMsg('Network error saving configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = hongniuDomain.trim().replace(/\/+$/, '');
    if (!clean.startsWith('https://') && !clean.startsWith('http://')) {
      setErrorMsg('Enter a valid URL starting with https://');
      return;
    }
    await persistAdminUpdate(
      {
        streamDomains: {
          ...(config?.streamDomains || {}),
          hongniu: clean,
        },
      },
      `Updated Hongniu domain-lock base to ${clean} across all linked movies`
    );
  };

  const handleSyncGithubRaw = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistAdminUpdate(
      {
        rawMoviesUrl: rawMoviesUrl.trim(),
        forceSync: true,
      },
      rawMoviesUrl.trim()
        ? 'Synced GitHub Raw movies.json into live NeliPlay catalog'
        : 'Cleared remote movies.json URL'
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
        // Keep direct URL if relative or non-standard
      }
    }

    const tmdbMatch = refUrl.match(/themoviedb\.org\/(?:movie|tv)\/(\d+)/i);
    const imdbMatch = refUrl.match(/(tt\d{5,})/i);

    const newEntry: CustomMovieDraft = {
      id: `adm-${Date.now().toString(36)}`,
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
      language: swahiliNarrated ? 'Swahili Narrated' : 'English',
      swahiliNarrated,
      posterImage: posterImage.trim() || undefined,
    };

    const nextList = [newEntry, ...(config?.customMovies || [])];
    await persistAdminUpdate(
      { customMovies: nextList },
      `Added "${newEntry.title}" to NeliPlay catalog`
    );

    setTitle('');
    setStreamUrl('');
    setRefUrl('');
    setPosterImage('');
  };

  const handleDeleteCustomMovie = async (id: string) => {
    const nextList = (config?.customMovies || []).filter((m) => m.id !== id);
    await persistAdminUpdate({ customMovies: nextList }, 'Removed movie from custom list');
  };

  const exportMoviesJsonText = JSON.stringify(
    {
      backupSource: 'https://cj.hongniuzy1.com',
      streamDomains: config?.streamDomains || { hongniu: hongniuDomain },
      movies: [
        ...(config?.customMovies || []),
        ...catalog
          .filter((m) => m.streamDomainKey === 'hongniu')
          .map((m) => ({
            title: m.title,
            streamDomainKey: m.streamDomainKey,
            streamPath: m.streamPath,
            tmdbUrl: m.tmdbId ? `https://www.themoviedb.org/movie/${m.tmdbId}` : undefined,
            imdbUrl: m.imdbId ? `https://www.imdb.com/title/${m.imdbId}/` : undefined,
            genre: m.genres[0] || 'Drama',
            country: m.country,
            year: m.year,
            swahiliNarrated: Boolean(m.swahiliNarrated),
          })),
      ],
    },
    null,
    2
  );

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportMoviesJsonText);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([exportMoviesJsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'movies.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-10 pt-24 pb-16 space-y-6 select-text">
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
              Domain-lock control, GitHub Raw movies.json sync &amp; direct catalog publishing
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-md bg-[#16161C] border border-white/10 px-3 py-1.5 text-xs font-mono-tabular text-zinc-300">
          <Film className="h-3.5 w-3.5 text-[#F41E83]" />
          {catalog.length} titles live
        </span>
      </div>

      {!user ? (
        <div className="rounded-xl border border-white/10 bg-[#121218] p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#F41E83]/15 text-[#F41E83]">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-bold text-white">Admin Sign-In Required</h2>
          <p className="mx-auto max-w-md text-xs sm:text-sm text-zinc-400">
            Sign in with the NeliPlay owner Google account to update stream domains, sync GitHub Raw{' '}
            <code className="text-zinc-200">movies.json</code>, and add movies.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#dc1775] px-5 py-2.5 text-sm font-semibold text-white transition-colors"
          >
            Sign in with Google
          </button>
        </div>
      ) : loading ? (
        <div className="rounded-xl border border-white/10 bg-[#121218] p-8 text-center text-sm text-zinc-400">
          Verifying admin credentials...
        </div>
      ) : errorMsg && !config ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 space-y-2">
          <p className="font-display text-base font-bold text-rose-300">Access Restricted</p>
          <p className="text-xs sm:text-sm text-zinc-300">
            Signed in as <span className="font-mono-tabular text-white">{user.email}</span>. {errorMsg}
          </p>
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
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs sm:text-sm font-medium text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* 1. Domain-Lock Switcher */}
          <form
            onSubmit={handleUpdateDomain}
            className="rounded-xl border border-white/10 bg-[#121218] p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Globe className="h-4 w-4 text-[#FF7A1A]" />
                  <span>Hongniu / RedBull Domain-Lock Switcher</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Movie play IDs (e.g. <code className="text-zinc-200">/play/aKrAgARe/index.m3u8</code>) stay intact. Swap only the CDN domain here if links lock. Backup source: <code className="text-zinc-300">https://cj.hongniuzy1.com</code>
                </p>
              </div>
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
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FF7A1A] hover:bg-[#e5680e] disabled:opacity-60 px-5 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors"
              >
                <RefreshCw className={`h-4 w-4 ${saving ? 'animate-spin' : ''}`} />
                <span>Update All Domain Links</span>
              </button>
            </div>
          </form>

          {/* 2. GitHub Raw movies.json Live Sync */}
          <form
            onSubmit={handleSyncGithubRaw}
            className="rounded-xl border border-white/10 bg-[#121218] p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-[#F41E83]" />
                  <span>GitHub Raw movies.json Sync</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Paste your GitHub Raw <code className="text-zinc-200">movies.json</code> URL. NeliPlay syncs updates automatically without redeploying.
                </p>
              </div>
              {config?.lastRemoteSyncAt && (
                <span className="text-[11px] font-mono-tabular text-zinc-400">
                  Synced {config.remoteMovieCount} entries ·{' '}
                  {new Date(config.lastRemoteSyncAt).toLocaleTimeString()}
                </span>
              )}
            </div>

            {config?.remoteSyncError && (
              <p className="text-xs text-rose-300">Last sync notice: {config.remoteSyncError}</p>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                value={rawMoviesUrl}
                onChange={(e) => setRawMoviesUrl(e.target.value)}
                placeholder="https://raw.githubusercontent.com/<user>/<repo>/main/movies.json"
                className="flex-1 rounded-lg border border-white/15 bg-[#0B0B10] px-3.5 py-2.5 text-sm font-mono-tabular text-white focus:border-[#F41E83] focus:outline-none"
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#dc1775] disabled:opacity-60 px-5 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors"
              >
                <RefreshCw className={`h-4 w-4 ${saving ? 'animate-spin' : ''}`} />
                <span>Save &amp; Sync JSON</span>
              </button>
            </div>
          </form>

          {/* 3. Quick Add Movie / Animation */}
          <form
            onSubmit={handleAddMovie}
            className="rounded-xl border border-white/10 bg-[#121218] p-5 sm:p-6 space-y-4"
          >
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Plus className="h-4 w-4 text-emerald-400" />
              <span>Add New Movie or Animation</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">Movie Title *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Wilderness Jungle"
                  required
                  className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Streaming URL (.m3u8, .mp4, embed) *
                </label>
                <input
                  type="url"
                  value={streamUrl}
                  onChange={(e) => setStreamUrl(e.target.value)}
                  placeholder="https://hn.bfvvs.com/play/.../index.m3u8"
                  required
                  className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm font-mono-tabular text-white focus:border-[#F41E83] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  TMDB or IMDb Link
                </label>
                <input
                  type="url"
                  value={refUrl}
                  onChange={(e) => setRefUrl(e.target.value)}
                  placeholder="https://www.themoviedb.org/movie/791523 or https://www.imdb.com/title/tt..."
                  className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Poster Image URL (optional)
                </label>
                <input
                  type="url"
                  value={posterImage}
                  onChange={(e) => setPosterImage(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:col-span-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1">Main Genre</label>
                  <select
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-2.5 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                  >
                    {MAIN_GENRES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1">Country</label>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="USA"
                    className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm text-white focus:border-[#F41E83] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1">Year</label>
                  <input
                    type="number"
                    min={1950}
                    max={2035}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#0B0B10] px-3 py-2 text-sm font-mono-tabular text-white focus:border-[#F41E83] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-5 text-xs text-zinc-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useHongniuLock}
                    onChange={(e) => setUseHongniuLock(e.target.checked)}
                    className="accent-[#FF7A1A]"
                  />
                  <span>Domain-lock via Hongniu key</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={swahiliNarrated}
                    onChange={(e) => setSwahiliNarrated(e.target.checked)}
                    className="accent-[#F41E83]"
                  />
                  <span>Swahili Narrated</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-white hover:bg-zinc-200 text-[#0A0A0F] font-bold px-5 py-2.5 text-xs sm:text-sm transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>Publish Movie</span>
              </button>
            </div>
          </form>

          {/* Custom Movies Added in Admin */}
          {config && config.customMovies.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-[#121218] p-5 sm:p-6 space-y-3">
              <h3 className="font-display text-sm sm:text-base font-bold text-white">
                Custom Added Movies ({config.customMovies.length})
              </h3>
              <div className="space-y-2">
                {config.customMovies.map((cm) => (
                  <div
                    key={cm.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-[#0B0B10] border border-white/8 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {cm.title}{' '}
                        <span className="text-xs font-normal text-zinc-400">
                          ({cm.year} · {cm.genre} · {cm.country})
                        </span>
                      </p>
                      <p className="text-[11px] font-mono-tabular text-zinc-500 truncate">
                        {cm.streamDomainKey && cm.streamPath
                          ? `[${cm.streamDomainKey}] ${cm.streamPath}`
                          : cm.streamUrl}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomMovie(cm.id)}
                      aria-label={`Remove ${cm.title}`}
                      className="rounded-md p-2 text-zinc-400 hover:text-rose-400 hover:bg-white/5 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Export Ready movies.json for GitHub */}
          <div className="rounded-xl border border-white/10 bg-[#121218] p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-white">
                  Export <code className="text-[#FF7A1A]">movies.json</code> for GitHub
                </h3>
                <p className="text-xs text-zinc-400">
                  Copy or download this formatted JSON directly into your GitHub repository.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3 py-2 text-xs font-semibold text-white transition-colors"
                >
                  {copiedJson ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3 py-2 text-xs font-semibold text-white transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download movies.json</span>
                </button>
              </div>
            </div>
            <pre className="max-h-56 overflow-auto rounded-lg bg-[#09090D] p-3.5 text-[11px] font-mono-tabular text-zinc-300 border border-white/8">
              {exportMoviesJsonText}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
};
