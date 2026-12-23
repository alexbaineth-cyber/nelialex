import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Check, Code2, Download, Lock, Play, Share2, Smartphone, Star, Volume2, VolumeX } from 'lucide-react';
import { Episode, LanguageCode, MediaItem } from '../types/media';
import { UI_COPY } from '../data/translations';
import { resolveAudioOptionsForItem } from '../data/catalog';
import { makeOfflineRecordKey, OfflineMediaRecord } from '../lib/offlineDownloads';
import { useViewerRegion } from '../lib/regionContext';
import { isAppOnlyItem, isSingleMovie } from '../lib/appOnly';
import { CastCredit, PosterVisual } from './BrandMark';
import { getVideoAudioBadge, MediaCard } from './MediaCard';
import { AppDownloadModal } from './AppDownloadModal';
import { TanzaniaBannerAdStrip } from './TanzaniaSponsorAd';
import { AdsterraRectangle300x250, AdsterraResponsiveLeaderboard } from './AdsterraAds';

interface MovieDetailsViewProps {
  item: MediaItem;
  catalog: MediaItem[];
  language: LanguageCode;
  savedIds: string[];
  downloadedIds: string[];
  offlineRecords?: OfflineMediaRecord[];
  downloadProgress?: number;
  onBack: () => void;
  onSelectItem: (item: MediaItem) => void;
  onPlay: (item: MediaItem, episodeId?: string) => void;
  onToggleSave: (mediaId: string) => void;
  onToggleDownload: (media: MediaItem) => void;
  onDownloadSelectedEpisodes?: (media: MediaItem, episodes: Episode[]) => void;
  onSaveFileToDevice?: (item: MediaItem, episodeId?: string) => void;
  onShare: (item: MediaItem, initialTab?: 'share' | 'embed') => void;
  onOpenCastPerson?: (actorName: string, actorId?: string) => void;
  showTanzaniaAds?: boolean;
  isGlobalPlayerOpen?: boolean;
}

export const MovieDetailsView: React.FC<MovieDetailsViewProps> = ({
  item,
  catalog,
  language,
  savedIds,
  downloadedIds,
  offlineRecords = [],
  downloadProgress,
  onBack,
  onSelectItem,
  onPlay,
  onToggleSave,
  onToggleDownload: _onToggleDownload,
  onDownloadSelectedEpisodes: _onDownloadSelectedEpisodes,
  onSaveFileToDevice: _onSaveFileToDevice,
  onShare,
  onOpenCastPerson,
  showTanzaniaAds = false,
  isGlobalPlayerOpen = false,
}) => {
  const t = UI_COPY[language].details;
  const heroCopy = UI_COPY[language].hero;
  const isSaved = savedIds.includes(item.id);
  const _isDownloaded = downloadedIds.includes(item.id);
  const [showAppDownloadModal, setShowAppDownloadModal] = useState(false);

  const [enrichedItem, setEnrichedItem] = useState<MediaItem>(item);
  const [previewYoutubeKeys, setPreviewYoutubeKeys] = useState<string[]>([]);
  const [previewKeyIdx, setPreviewKeyIdx] = useState(0);
  const [previewIframeReady, setPreviewIframeReady] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);
  const trailerPreviewCacheRef = useRef<Map<string, string[]>>(new Map());
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const isTrailerPaused = isGlobalPlayerOpen || showAppDownloadModal;
  const activePreviewYoutubeKey = previewYoutubeKeys[previewKeyIdx] || null;

  useEffect(() => {
    setEnrichedItem(item);
    let cancelled = false;

    const needsFullEpisodes =
      (item.totalEpisodes || 0) > (item.episodes?.length || 0);

    if (needsFullEpisodes || (item.playbackVersions?.length || 0) === 0) {
      fetch(`/api/catalog/item/${encodeURIComponent(item.watchId || item.id)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { item?: MediaItem } | null) => {
          if (cancelled || !data?.item) return;
          setEnrichedItem((prev) => ({
            ...prev,
            episodes: data.item!.episodes?.length ? data.item!.episodes : prev.episodes,
            totalEpisodes: data.item!.episodes?.length || prev.totalEpisodes,
            streamUrl: data.item!.streamUrl || prev.streamUrl,
            playbackVersions: data.item!.playbackVersions?.length
              ? data.item!.playbackVersions
              : prev.playbackVersions,
            audioTracks: data.item!.audioTracks?.length
              ? data.item!.audioTracks
              : prev.audioTracks,
            originalLanguage: data.item!.originalLanguage || prev.originalLanguage,
            languageConfirmed: data.item!.languageConfirmed ?? prev.languageConfirmed,
            swahiliNarrated: data.item!.swahiliNarrated ?? prev.swahiliNarrated,
          }));
        })
        .catch(() => {
          // Keep preview episode fallback if offline
        });
    }

    if (item.tmdbId) {
      fetch(`/api/tmdb/details/${item.kind}/${item.tmdbId}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled || !data?.item) return;
          setEnrichedItem((prev) => ({
            ...prev,
            ...data.item,
            country: prev.country,
            genres: prev.genres,
            contentId: prev.contentId,
            watchId: prev.watchId,
            shareId: prev.shareId,
            streamUrl: prev.streamUrl,
            bunnyLibraryId: prev.bunnyLibraryId,
            bunnyVideoId: prev.bunnyVideoId,
            audioTracks: prev.audioTracks,
            playbackVersions: prev.playbackVersions,
            originalLanguage: prev.originalLanguage,
            languageConfirmed: prev.languageConfirmed,
            swahiliNarrated: prev.swahiliNarrated,
            episodes: prev.episodes,
            totalEpisodes: prev.totalEpisodes,
          }));
        })
        .catch(() => {
          // Keep current item details
        });
    }

    return () => {
      cancelled = true;
    };
  }, [item]);

  const { isSwahiliPriorityRegion, isSuperVip } = useViewerRegion();

  const audioOptions = useMemo(() => {
    const opts = resolveAudioOptionsForItem(enrichedItem, catalog);
    if (!isSwahiliPriorityRegion || opts.length < 2) return opts;
    return [...opts].sort((a, b) => Number(Boolean(b.isSwahiliNarrated)) - Number(Boolean(a.isSwahiliNarrated)));
  }, [catalog, enrichedItem, isSwahiliPriorityRegion]);

  const audioBadge = useMemo(
    () => getVideoAudioBadge(enrichedItem, catalog, isSwahiliPriorityRegion),
    [catalog, enrichedItem, isSwahiliPriorityRegion]
  );

  const seasons = useMemo(() => {
    if (!enrichedItem.episodes?.length) return [];
    return Array.from(new Set(enrichedItem.episodes.map((ep) => ep.season))).sort((a, b) => a - b);
  }, [enrichedItem.episodes]);

  const [selectedSeason, setSelectedSeason] = useState<number>(seasons[0] || 1);

  useEffect(() => {
    setSelectedSeason(seasons[0] || 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [enrichedItem.id, seasons]);

  const seasonEpisodes: Episode[] = useMemo(() => {
    if (!enrichedItem.episodes?.length) return [];
    return enrichedItem.episodes.filter((ep) => ep.season === selectedSeason);
  }, [enrichedItem.episodes, selectedSeason]);

  const primaryEpisodeId = seasonEpisodes[0]?.id;

  // Auto-fetch YouTube trailer for the Movie Details backdrop stage
  useEffect(() => {
    setPreviewYoutubeKeys([]);
    setPreviewKeyIdx(0);
    setPreviewIframeReady(false);
    setPreviewMuted(true);

    let cancelled = false;
    const targetKind = item.kind;
    const targetTmdbId = enrichedItem.tmdbId || item.tmdbId;
    const targetTitle = enrichedItem.title || item.title;
    const targetYear = enrichedItem.year || item.year;
    const cacheKey = `${targetKind}:${targetTmdbId || item.id}:${targetYear}`;

    const cached = trailerPreviewCacheRef.current.get(cacheKey);
    if (cached) {
      setPreviewYoutubeKeys(cached);
      return undefined;
    }

    const params = new URLSearchParams({
      kind: targetKind,
      title: targetTitle,
      year: String(targetYear),
    });
    if (targetTmdbId) {
      params.set('tmdbId', String(targetTmdbId));
    }

    fetch(`/api/tmdb/trailer?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            youtubeKeys?: string[];
            youtubeKey?: string | null;
          } | null
        ) => {
          if (cancelled || !data) return;
          const keys = Array.from(
            new Set(
              [
                ...(Array.isArray(data.youtubeKeys) ? data.youtubeKeys : []),
                ...(data.youtubeKey ? [data.youtubeKey] : []),
              ].filter(Boolean)
            )
          );
          trailerPreviewCacheRef.current.set(cacheKey, keys);
          if (keys.length > 0) {
            setPreviewYoutubeKeys(keys);
            setPreviewKeyIdx(0);
          }
        }
      )
      .catch(() => {
        // Keep static backdrop if trailer lookup fails
      });

    return () => {
      cancelled = true;
    };
  }, [item.id, item.kind, item.tmdbId, enrichedItem.tmdbId, enrichedItem.title, enrichedItem.year, item.title, item.year]);

  // Reset ready/mute state when pausing/unmounting trailer iframe
  useEffect(() => {
    if (isTrailerPaused) {
      setPreviewIframeReady(false);
      setPreviewMuted(true);
    }
  }, [isTrailerPaused]);

  // Listen for YouTube IFrame errors (100/101/150) and cycle to next trailer key cleanly
  useEffect(() => {
    if (!activePreviewYoutubeKey || isTrailerPaused) return undefined;

    const handleYtMessage = (event: MessageEvent) => {
      if (!event.origin.includes('youtube.com')) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'onError' && (data.info === 100 || data.info === 101 || data.info === 150)) {
          setPreviewIframeReady(false);
          setPreviewKeyIdx((prev) => prev + 1);
        }
      } catch {
        // Ignore non-JSON YouTube messages
      }
    };

    window.addEventListener('message', handleYtMessage);
    return () => window.removeEventListener('message', handleYtMessage);
  }, [activePreviewYoutubeKey, isTrailerPaused]);

  const registerYouTubeIframeListener = () => {
    setPreviewIframeReady(true);
    const frameWindow = previewIframeRef.current?.contentWindow;
    if (!frameWindow) return;
    try {
      frameWindow.postMessage(JSON.stringify({ event: 'listening', id: 1 }), 'https://www.youtube.com');
      frameWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'] }),
        'https://www.youtube.com'
      );
    } catch {
      // Ignore postMessage restriction if iframe unmounted
    }
  };

  const toggleBackdropTrailerMute = () => {
    const nextMuted = !previewMuted;
    setPreviewMuted(nextMuted);
    const frameWindow = previewIframeRef.current?.contentWindow;
    if (frameWindow) {
      frameWindow.postMessage(
        JSON.stringify({
          event: 'command',
          func: nextMuted ? 'mute' : 'unMute',
          args: [],
        }),
        'https://www.youtube.com'
      );
    }
  };

  // Strictly recommend ONLY titles that exist inside the 83-movie catalog
  const similarItems = useMemo(() => {
    const mainGenre = enrichedItem.genres[0];
    const sameMainGenre = catalog.filter(
      (other) => other.id !== enrichedItem.id && mainGenre && other.genres[0] === mainGenre
    );
    const sameCountry = catalog.filter(
      (other) =>
        other.id !== enrichedItem.id &&
        !sameMainGenre.includes(other) &&
        other.country === enrichedItem.country
    );
    const rest = catalog.filter(
      (other) =>
        other.id !== enrichedItem.id &&
        !sameMainGenre.includes(other) &&
        !sameCountry.includes(other)
    );
    return [...sameMainGenre, ...sameCountry, ...rest].slice(0, 6);
  }, [catalog, enrichedItem]);

  return (
    <article className="min-h-screen bg-[#0A0A0F] select-none">
      {/* Backdrop Stage */}
      <section className="pt-[calc(3.5rem+env(safe-area-inset-top,0px))] md:pt-16 bg-[#0A0A0F]">
        <div className="relative w-full overflow-hidden">
          <div className="absolute inset-0">
            <PosterVisual
              item={enrichedItem}
              variant="backdrop"
              className="object-cover object-top"
            />
            {activePreviewYoutubeKey && !isTrailerPaused && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-700 ${
                  previewIframeReady ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <iframe
                  ref={previewIframeRef}
                  key={`${enrichedItem.id}-${activePreviewYoutubeKey}`}
                  src={`https://www.youtube.com/embed/${encodeURIComponent(activePreviewYoutubeKey)}?autoplay=1&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(activePreviewYoutubeKey)}&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1`}
                  title={`${enrichedItem.title} trailer preview`}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  tabIndex={-1}
                  onLoad={registerYouTubeIframeListener}
                  className="h-full w-full scale-[1.24] border-0 pointer-events-none"
                />
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-[#0A0A0F]/94 via-[#0A0A0F]/60 to-transparent" />
            <div className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-t from-[#0A0A0F] via-[#0A0A0F]/35 to-[#0A0A0F]/45" />
          </div>

          <div className="relative z-10 mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 py-6 sm:py-8 lg:py-12 min-h-[420px] sm:min-h-[490px] lg:min-h-[550px] flex flex-col justify-between">
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 rounded-md bg-black/55 backdrop-blur-md border border-white/15 px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-black/75 transition-colors min-h-[40px]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{t.back}</span>
              </button>

              {activePreviewYoutubeKey && previewIframeReady && !isTrailerPaused && (
                <button
                  type="button"
                  onClick={toggleBackdropTrailerMute}
                  aria-label={previewMuted ? 'Unmute trailer preview' : 'Mute trailer preview'}
                  className="inline-flex items-center gap-2 rounded-full bg-black/60 hover:bg-black/85 backdrop-blur-md border border-white/15 px-3.5 py-2 text-xs font-semibold text-white transition-colors min-h-[40px]"
                >
                  {previewMuted ? (
                    <VolumeX className="h-4 w-4 text-zinc-200" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-[#F41E83]" />
                  )}
                  <span className="hidden sm:inline">
                    {previewMuted
                      ? language === 'sw'
                        ? 'Washa Sauti ya Trailer'
                        : 'Unmute Trailer'
                      : language === 'sw'
                      ? 'Zima Sauti ya Trailer'
                      : 'Mute Trailer'}
                  </span>
                </button>
              )}
            </div>

            {/* Portrait Poster + Details Alignment */}
            <div className="mt-10 flex flex-col md:flex-row md:items-end gap-7 lg:gap-10">
              <div className="w-36 sm:w-44 lg:w-52 shrink-0">
                <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-[#16161B] shadow-[0_20px_50px_rgba(0,0,0,0.85)] ring-1 ring-white/20">
                  <PosterVisual item={enrichedItem} variant="poster" />
                  {(audioBadge.tone === 'dub' || audioBadge.tone === 'sw') && (
                    <div
                      className={`pointer-events-none absolute top-2.5 left-2.5 rounded-sm px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide shadow ${
                        audioBadge.tone === 'dub'
                          ? 'bg-sky-600/95 text-white'
                          : 'bg-[#F41E83]/95 text-white'
                      }`}
                    >
                      {audioBadge.tone === 'dub' ? 'Dual Audio' : 'Swahili'}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex-1 min-w-0 space-y-4">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-zinc-200 select-none">
                  <span className="font-bold text-[#F41E83]">
                    {enrichedItem.contentType === 'short_drama'
                      ? heroCopy.shortDrama
                      : enrichedItem.contentType === 'anime'
                      ? heroCopy.anime
                      : enrichedItem.kind === 'series'
                      ? heroCopy.series
                      : heroCopy.movie}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{enrichedItem.country}</span>
                  <span aria-hidden="true">·</span>
                  <span>{enrichedItem.year}</span>
                  <span aria-hidden="true">·</span>
                  <span>{enrichedItem.durationLabel}</span>
                  {enrichedItem.episodes && enrichedItem.episodes.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-white">
                        {enrichedItem.episodes.length} {t.episodes}
                      </span>
                    </>
                  )}
                  {enrichedItem.videoAspectRatio === '9:16' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="rounded bg-[#FF7A1A]/20 border border-[#FF7A1A]/40 px-1.5 py-0.5 text-[11px] font-bold text-[#FF7A1A]">
                        9:16 Portrait
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{enrichedItem.genres[0]}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      enrichedItem.ageRating === '18+'
                        ? 'rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold text-amber-300'
                        : undefined
                    }
                  >
                    {enrichedItem.ageRating}
                  </span>
                  {audioOptions.length > 1 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-zinc-100 font-semibold">
                        {audioOptions.length} Audio Versions
                      </span>
                    </>
                  )}
                </div>

                <div>
                  <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white [text-wrap:balance] drop-shadow-sm select-text cursor-text">
                    {enrichedItem.title}
                  </h1>
                  {enrichedItem.originalTitle &&
                    enrichedItem.originalTitle !== enrichedItem.title && (
                      <p className="mt-1 text-xs sm:text-sm text-zinc-400 select-text cursor-text">
                        {enrichedItem.originalTitle}
                      </p>
                    )}
                </div>

                <div className="flex items-center gap-2 text-sm text-zinc-200 font-mono-tabular select-none">
                  <Star className="h-4 w-4 fill-[#FF7A1A] text-[#FF7A1A]" />
                  <span className="font-bold text-white">{enrichedItem.rating.toFixed(1)}</span>
                  <span className="text-zinc-400">/ 10</span>
                  <span aria-hidden="true" className="text-zinc-500">·</span>
                  <span className="text-zinc-300">
                    {enrichedItem.votes} {t.votes}
                  </span>
                </div>

                <p className="max-w-2xl text-sm sm:text-base text-zinc-100 leading-relaxed drop-shadow-sm select-text cursor-text">
                  {language === 'sw' ? enrichedItem.synopsisSw : enrichedItem.synopsisEn}
                </p>

                {audioOptions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-200">
                    <span className="text-zinc-400 font-medium">
                      {language === 'sw' ? 'Toleo la Sauti:' : 'Available Audio:'}
                    </span>
                    {audioOptions.map((ver, idx) => (
                      <span
                        key={`${ver.id}-${idx}`}
                        className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                          ver.isSwahiliNarrated
                            ? 'border-[#F41E83]/50 bg-[#F41E83]/15 text-[#ff73b5]'
                            : ver.languageConfirmed === false
                            ? 'border-zinc-600/60 bg-zinc-800/70 text-zinc-300'
                            : 'border-white/20 bg-white/10 text-white'
                        }`}
                      >
                        {ver.label || ver.versionLabel || ver.languageName}
                      </span>
                    ))}
                  </div>
                )}

                {!isSuperVip && isAppOnlyItem(enrichedItem) && (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {language === 'sw'
                        ? 'Inapatikana kwenye App ya NeliPlay pekee'
                        : 'Only available to watch in the NeliPlay App'}
                    </span>
                  </div>
                )}

                <div className="pt-2 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3">
                  {!isSuperVip && isAppOnlyItem(enrichedItem) ? (
                    <button
                      type="button"
                      onClick={() => setShowAppDownloadModal(true)}
                      className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 rounded-md bg-emerald-600 hover:bg-emerald-500 px-5 sm:px-6 py-3 text-sm font-bold text-white min-h-[44px] whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Lock className="h-4 w-4 shrink-0" />
                      <span>{language === 'sw' ? 'Tazama Kwenye App' : 'Watch in App'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onPlay(enrichedItem, primaryEpisodeId)}
                      className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 rounded-md bg-[#F41E83] hover:bg-[#e01977] px-5 sm:px-6 py-3 text-sm font-bold text-white min-h-[44px] whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Play className="h-4 w-4 fill-white" />
                      <span>{t.watchNow}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleSave(enrichedItem.id)}
                    className="inline-flex items-center justify-center gap-2 rounded-md bg-black/55 backdrop-blur-md border border-white/20 px-4 sm:px-5 py-3 text-xs sm:text-sm font-semibold text-white min-h-[44px] whitespace-nowrap shrink-0 hover:bg-black/75 transition-colors"
                  >
                    {isSaved ? (
                      <Check className="h-4 w-4 text-[#F41E83] shrink-0" />
                    ) : (
                      <Bookmark className="h-4 w-4 shrink-0" />
                    )}
                    <span className="truncate">{isSaved ? t.savedInList : t.addToList}</span>
                  </button>

                  {(isSuperVip || !isAppOnlyItem(enrichedItem)) && (
                    <button
                      type="button"
                      onClick={() => setShowAppDownloadModal(true)}
                      className="inline-flex items-center justify-center gap-2 rounded-md bg-black/55 backdrop-blur-md border border-white/20 px-4 sm:px-5 py-3 text-xs sm:text-sm font-semibold text-white min-h-[44px] whitespace-nowrap shrink-0 hover:bg-black/75 transition-colors"
                    >
                      <Smartphone className="h-4 w-4 text-[#0099FF] shrink-0" />
                      <span className="truncate">
                        {enrichedItem.episodes && enrichedItem.episodes.length > 0
                          ? language === 'sw'
                            ? `Pakua App (${enrichedItem.episodes.length})`
                            : `Download in App (${enrichedItem.episodes.length})`
                          : language === 'sw'
                          ? 'Pakua Kwenye App'
                          : 'Download in App'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onShare(enrichedItem, 'share')}
                    aria-label={t.share}
                    className="inline-flex items-center justify-center gap-2 rounded-md bg-black/45 backdrop-blur-md border border-white/15 px-4 py-3 text-xs sm:text-sm font-medium text-zinc-100 min-h-[44px] whitespace-nowrap shrink-0 hover:bg-black/70 transition-colors"
                  >
                    <Share2 className="h-4 w-4" />
                    <span>{t.share}</span>
                  </button>

                  {isSingleMovie(enrichedItem) && (isSuperVip || !isAppOnlyItem(enrichedItem)) && (
                    <button
                      type="button"
                      onClick={() => onShare(enrichedItem, 'embed')}
                      aria-label={t.embed}
                      className="inline-flex items-center justify-center gap-2 rounded-md bg-black/45 backdrop-blur-md border border-white/15 px-4 py-3 text-xs sm:text-sm font-medium text-zinc-100 min-h-[44px] whitespace-nowrap shrink-0 hover:bg-black/70 transition-colors"
                    >
                      <Code2 className="h-4 w-4 text-[#FF7A1A]" />
                      <span>{t.embed}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Structured Full-Page Content Below Hero */}
      <section className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10 py-8 sm:py-12 space-y-12 border-t border-white/8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Main Left 8 Columns */}
          <div className="lg:col-span-8 space-y-10">
            {enrichedItem.episodes && enrichedItem.episodes.length > 0 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-xl font-bold text-white">
                    {t.episodes} ({enrichedItem.episodes.length})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAppDownloadModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#1B1B24] hover:bg-[#252533] border border-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                    >
                      <Download className="h-3.5 w-3.5 text-[#0099FF]" />
                      <span>{language === 'sw' ? 'Pakua Kwenye App' : 'Download in App'}</span>
                    </button>
                    {seasons.length > 1 && (
                      <div className="inline-flex flex-wrap rounded-md bg-[#16161B] p-1 gap-1">
                        {seasons.map((seasonNum) => (
                          <button
                            key={seasonNum}
                            type="button"
                            onClick={() => setSelectedSeason(seasonNum)}
                            className={`rounded px-3.5 py-1.5 text-xs font-medium transition-colors ${
                              selectedSeason === seasonNum
                                ? 'bg-[#F41E83] text-white font-semibold'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {t.season} {seasonNum}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="divide-y divide-white/8 rounded-xl bg-[#131317] overflow-hidden border border-white/8">
                  {seasonEpisodes.map((ep) => {
                    const epSaved = offlineRecords.some(
                      (r) => r.recordKey === makeOfflineRecordKey(enrichedItem.id, ep.id) && r.hasPlayableVideo
                    );
                    return (
                      <div
                        key={ep.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-5 hover:bg-[#1A1A20] transition-colors"
                      >
                        <div className="flex items-start gap-4 min-w-0">
                          <button
                            type="button"
                            onClick={() => onPlay(enrichedItem, ep.id)}
                            aria-label={`${t.playEpisode} ${ep.number}`}
                            className="relative hidden sm:block w-36 aspect-video shrink-0 overflow-hidden rounded-md bg-[#1D1D24] group"
                          >
                            <PosterVisual item={enrichedItem} variant="backdrop" />
                            <div className="absolute inset-0 bg-black/35 group-hover:bg-black/50 transition-colors flex items-center justify-center">
                              <Play className="h-5 w-5 fill-white text-white" />
                            </div>
                          </button>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono-tabular">
                              <span>
                                S{ep.season} · E{ep.number}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{ep.durationMinutes}m</span>
                              {epSaved && (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                                  <Check className="h-2.5 w-2.5" />
                                  Offline
                                </span>
                              )}
                            </div>
                            <h3 className="mt-1 font-display text-sm sm:text-base font-semibold text-white">
                              {ep.number}. {language === 'sw' ? ep.titleSw : ep.titleEn}
                            </h3>
                            <p className="mt-1 text-xs sm:text-sm text-zinc-400 line-clamp-2">
                              {language === 'sw' ? ep.synopsisSw : ep.synopsisEn}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onPlay(enrichedItem, ep.id)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F41E83] hover:bg-[#e01977] px-4 py-2 text-xs font-bold text-white whitespace-nowrap shrink-0 min-h-[40px] transition-colors"
                        >
                          <Play className="h-3.5 w-3.5 fill-white" />
                          <span>{t.playEpisode}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Cast Grid */}
            {enrichedItem.cast.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-xl font-bold text-white">{t.cast}</h2>
                  {onOpenCastPerson && (
                    <button
                      type="button"
                      onClick={() => onOpenCastPerson('', undefined)}
                      className="text-xs font-semibold text-[#F41E83] hover:text-white transition-colors"
                    >
                      {UI_COPY[language].sections.seeAll}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {enrichedItem.cast.map((actor) => (
                    <button
                      key={actor.id}
                      type="button"
                      onClick={() => onOpenCastPerson?.(actor.name, actor.id)}
                      className="text-left rounded-lg hover:ring-1 hover:ring-[#F41E83]/50 transition-all"
                    >
                      <CastCredit
                        member={actor}
                        role={language === 'sw' ? actor.roleSw : actor.roleEn}
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Synopsis */}
            <div className="space-y-2.5">
              <h2 className="font-display text-xl font-bold text-white">{t.synopsis}</h2>
              <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-3xl select-text cursor-text">
                {language === 'sw' ? enrichedItem.synopsisSw : enrichedItem.synopsisEn}
              </p>
            </div>
          </div>

          {/* Right 4 Columns: Title Details Table */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24">
            <div className="rounded-xl bg-[#131317] border border-white/8 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-white">{t.infoHeader}</h2>
              </div>
              <dl className="divide-y divide-white/8 text-sm">
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-zinc-400 shrink-0">{t.titleLabel}</dt>
                  <dd className="text-right font-medium text-white min-w-0 break-words select-text cursor-text">{enrichedItem.title}</dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-zinc-400 shrink-0">{t.countryLabel}</dt>
                  <dd className="text-right font-medium text-white min-w-0 break-words">{enrichedItem.country}</dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-zinc-400 shrink-0">{t.genreLabel}</dt>
                  <dd className="text-right font-medium text-white min-w-0 break-words">
                    {enrichedItem.genres.join(', ')}
                  </dd>
                </div>
                {enrichedItem.categoryLabel && (
                  <div className="flex justify-between gap-4 py-3">
                    <dt className="text-zinc-400 shrink-0">Studio</dt>
                    <dd className="text-right font-semibold text-[#F41E83] min-w-0 break-words">
                      {enrichedItem.categoryLabel}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-zinc-400 shrink-0">{t.yearLabel}</dt>
                  <dd className="text-right font-medium text-white font-mono-tabular shrink-0 select-none">
                    {enrichedItem.year}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-zinc-400 shrink-0">{t.languageLabel}</dt>
                  <dd className="text-right font-medium text-white min-w-0 break-words">
                    {audioOptions.length > 1
                      ? audioOptions.map((a) => a.languageName).join(' / ')
                      : enrichedItem.language}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-zinc-400 shrink-0">{t.durationLabel}</dt>
                  <dd className="text-right font-medium text-white font-mono-tabular shrink-0">
                    {enrichedItem.durationLabel}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-zinc-400 shrink-0">Content ID</dt>
                  <dd className="text-right font-semibold text-white font-mono-tabular min-w-0 break-all">
                    {enrichedItem.contentId}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-zinc-400 shrink-0">Watch / Share ID</dt>
                  <dd className="text-right font-medium text-zinc-200 font-mono-tabular min-w-0 break-all">
                    {enrichedItem.watchId} · {enrichedItem.shareId}
                  </dd>
                </div>
              </dl>
            </div>
          </aside>
        </div>

        <TanzaniaBannerAdStrip
          visible={showTanzaniaAds}
          language={language}
          placement="details_page"
          initialBannerIndex={0}
          className="max-w-5xl mx-auto pt-4"
        />
        <AdsterraRectangle300x250
          className="max-w-5xl mx-auto pt-6"
        />

        {/* Similar Titles Row (Strictly from the 83 real NeliPlay catalog movies) */}
        {similarItems.length > 0 && (
          <div className="pt-8 border-t border-white/8 space-y-5">
            <h2 className="font-display text-xl font-bold text-white">{t.similar}</h2>
            <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
              {similarItems.map((similar) => (
                <MediaCard
                  key={similar.id}
                  item={similar}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(similar.id)}
                  onOpenDetails={onSelectItem}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              ))}
            </div>
          </div>
        )}

        <AdsterraResponsiveLeaderboard
          className="max-w-5xl mx-auto pt-6"
        />
      </section>

      {showAppDownloadModal && (
        <AppDownloadModal
          item={enrichedItem}
          language={language}
          isSaved={isSaved}
          onToggleSave={onToggleSave}
          appOnlyMode={!isSuperVip && isAppOnlyItem(enrichedItem)}
          onClose={() => setShowAppDownloadModal(false)}
        />
      )}
    </article>
  );
};
