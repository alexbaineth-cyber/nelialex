export type ServerContentType = 'movie' | 'series' | 'anime' | 'short_drama';

export interface ServerAdConfig {
  hasEmbeddedAd: boolean;
  adDurationSeconds: number;
  skipWindowSeconds: number;
  skipTargetSeconds: number;
}

export interface ServerEpisodeRecord {
  id: string;
  season: number;
  seasonName?: string;
  number: number;
  titleSw: string;
  titleEn: string;
  originalTitle?: string;
  durationMinutes: number;
  synopsisSw: string;
  synopsisEn: string;
  originalSynopsis?: string;
  streamUrl?: string;
  posterImage?: string;
}

export interface ServerAudioTrackRecord {
  id: string;
  label: string;
  languageName: string;
  streamUrl: string;
  isSwahiliNarrated?: boolean;
  versionLabel?: string;
  audioLanguage?: string;
  languageConfirmed?: boolean;
  isOriginalAudio?: boolean;
  isDubbed?: boolean;
  subtitleLanguage?: string;
  providerName?: string;
  sourceStatus?: 'active' | 'unavailable' | 'checking';
  episodes?: ServerEpisodeRecord[];
}

export interface ServerPlaybackVersionRecord {
  versionId: string;
  canonicalMovieId: string;
  tmdbId?: number;
  providerMovieId: string;
  providerName: string;
  watchId?: string;
  shareId?: string;
  streamUrl: string;
  episodes?: ServerEpisodeRecord[];
  audioLanguage: string;
  languageConfirmed: boolean;
  isOriginalAudio?: boolean;
  isDubbed?: boolean;
  isSwahiliNarrated?: boolean;
  subtitleLanguage?: string;
  versionLabel: string;
  sourceStatus: 'active' | 'unavailable' | 'checking';
  rightsStatus: 'verified' | 'provider_api' | 'restricted';
  verifiedAt: number;
  providerTitle?: string;
  providerPoster?: string;
}

export interface ServerMediaRecord {
  id: string;
  order?: number;
  tmdbId?: number;
  imdbId?: string;
  contentId: string;
  sourceId?: string;
  watchId: string;
  shareId: string;
  alternativeIds?: string[];
  kind: 'movie' | 'series';
  contentType?: ServerContentType;
  categoryLabel?: string;
  title: string;
  originalTitle?: string;
  alternativeTitles?: string[];
  year: number;
  country: string;
  genres: string[];
  language: string;
  originalLanguage?: string;
  languageConfirmed?: boolean;
  swahiliNarrated?: boolean;
  isDualAudio?: boolean;
  rating: number;
  votes?: string;
  durationMinutes?: number;
  durationLabel?: string;
  ageRating?: string;
  image?: string;
  providerPoster?: string;
  backdropImage?: string;
  artworkTheme?: Record<string, string>;
  featured?: boolean;
  popular?: boolean;
  topOfWeek?: boolean;
  isNew?: boolean;
  streamUrl?: string;
  streamDomainKey?: string;
  streamPath?: string;
  sourceProvider?: string;
  bunnyLibraryId?: string;
  bunnyVideoId?: string;
  audioTracks?: ServerAudioTrackRecord[];
  playbackVersions?: ServerPlaybackVersionRecord[];
  synopsisEn: string;
  synopsisSw?: string;
  originalSynopsis?: string;
  castIds?: string[];
  actorNames?: string[];
  episodes?: ServerEpisodeRecord[];
  totalEpisodes?: number;
  remarks?: string;
  videoAspectRatio?: '16:9' | '9:16' | 'auto';
  translationStatus?: 'not_needed' | 'pending' | 'translated' | 'failed';
  translationSource?: 'tmdb' | 'gemini' | 'manual' | 'none';
  translationError?: string;
  tmdbStatus?: 'matched' | 'unmatched' | 'manual' | 'skipped';
  rightsVerified?: boolean;
  rightsStatus?: 'verified' | 'provider_api' | 'restricted';
  visibility?: 'public' | 'hidden';
  providerOriginalCategory?: string;
  verifiedContentType?: ServerContentType;
  explicitContentReviewStatus?: 'approved' | 'manual_review' | 'rejected';
  catalogueEligibility?: 'eligible' | 'review_required' | 'excluded';
  reviewReason?: string;
  adConfig?: ServerAdConfig;
  appOnly?: boolean;
  vodTime?: string;
  updatedAt?: number;
  subtitles?: { startSec: number; endSec: number; sw: string; en: string }[];
}

export interface HongniuDomainConfig {
  host: string;
  label: string;
  apiPath: string;
  format: 'json' | 'xml';
  role: 'primary' | 'backup' | 'candidate';
  verified: boolean;
  lastCheckedAt: number | null;
  lastStatus: 'healthy' | 'unhealthy' | 'unsupported' | 'untested';
  lastHttpStatus?: number | null;
  lastError?: string | null;
  latencyMs?: number | null;
  sampleTotal?: number | null;
}

export interface HongniuImportLog {
  id: string;
  timestamp: number;
  mode: 'bootstrap' | 'incremental' | 'full' | 'retry_failed' | 'manual_page' | 'health_check';
  endpoint: string;
  pagesProcessed: number;
  totalPages: number;
  imported: number;
  updated: number;
  skipped: number;
  failed: number;
  status: 'completed' | 'running' | 'failed';
  message: string;
}

export interface HongniuCategoryCursor {
  nextPage: number;
  pagecount: number;
  total: number;
  lastSyncedAt: number;
}

export interface HongniuSyncState {
  activeEndpoint: string;
  primaryHost: string;
  backupHost: string;
  failoverActive: boolean;
  failoverReason: string | null;
  lastFailoverAt: number | null;
  totalRemoteRecords: number;
  totalRemotePages: number;
  lastProcessedPage: number;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedPages: number[];
  isSyncing: boolean;
  activeSyncMode: string | null;
  scheduledSyncEnabled: boolean;
  continuousSyncEnabled?: boolean;
  categoryCursors?: Record<string, HongniuCategoryCursor>;
  lastSyncedAt: number | null;
  lastHealthCheckAt: number | null;
  lastError: string | null;
  domains: HongniuDomainConfig[];
  logs: HongniuImportLog[];
}

export interface TranslationCacheEntry {
  sourceHash: string;
  originalTitle: string;
  translatedTitle: string;
  originalSynopsis?: string;
  translatedSynopsis?: string;
  translatedGenres?: string[];
  translatedCategory?: string;
  episodeTitles?: Record<string, string>;
  provider: 'gemini' | 'tmdb' | 'manual';
  updatedAt: number;
}

export interface AdminItemOverride {
  title?: string;
  synopsisEn?: string;
  contentType?: ServerContentType;
  genres?: string[];
  categoryLabel?: string;
  tmdbId?: number;
  tmdbStatus?: 'matched' | 'unmatched' | 'manual' | 'skipped';
  image?: string;
  backdropImage?: string;
  visibility?: 'public' | 'hidden';
  rightsVerified?: boolean;
  rightsStatus?: 'verified' | 'provider_api' | 'restricted';
  explicitContentReviewStatus?: 'approved' | 'manual_review' | 'rejected';
  catalogueEligibility?: 'eligible' | 'review_required' | 'excluded';
  reviewReason?: string;
  videoAspectRatio?: '16:9' | '9:16' | 'auto';
  adConfig?: ServerAdConfig;
  updatedAt: number;
}

export interface CountryTelemetryEntry {
  code: string;
  name: string;
  pageViews: number;
  uniqueVisitors: number;
  plays: number;
}

export interface SearchQueryTelemetryEntry {
  query: string;
  count: number;
  zeroResults: number;
  lastResultCount: number;
  lastSearchedAt: number;
}

export interface DailyTelemetryEntry {
  date: string;
  pageViews: number;
  plays: number;
  searches: number;
  shares: number;
}

export interface AppVisitorRecord {
  firstSeenAt: number;
  lastSeenAt: number;
  packageName: string;
  appVersion?: string;
  countryCode?: string;
  sessions: number;
}

export interface AppDailyTelemetryEntry {
  date: string;
  sessions: number;
  newUsers: number;
  plays: number;
}

export interface TzAdUserRecord {
  firstTapAt: number;
  lastTapAt: number;
  taps: number;
  lastPlacement?: string;
}

export interface TzAdDailyEntry {
  date: string;
  taps: number;
  uniqueUsers: number;
}

export interface MeasuredTelemetryStore {
  playbackErrors: number;
  downloadErrors: number;
  totalPlays: number;
  totalSearches?: number;
  totalShares?: number;
  totalDownloads?: number;
  totalTzAdTaps?: number;
  tzAdTotalUniqueUsersAllTime?: number;
  tzAdTapsByPlacement?: Record<string, number>;
  tzAdTapsByAdId?: Record<string, number>;
  tzAdUniqueUsers?: Record<string, TzAdUserRecord>;
  tzAdDailyStats?: Record<string, TzAdDailyEntry>;
  viewCountsById: Record<string, number>;
  sharesById?: Record<string, number>;
  downloadsById?: Record<string, number>;
  playsByCategory?: Record<string, number>;
  totalPageViews?: number;
  pageViewsByPath?: Record<string, number>;
  recentVisitors?: Record<string, number>;
  totalUniqueVisitorsAllTime?: number;
  appVisitors?: Record<string, AppVisitorRecord>;
  totalAppUsersAllTime?: number;
  appSessionsTotal?: number;
  appPlaysTotal?: number;
  appDailyStats?: Record<string, AppDailyTelemetryEntry>;
  visitorCountryMap?: Record<string, string>;
  visitorsByCountry?: Record<string, CountryTelemetryEntry>;
  searchQueries?: Record<string, SearchQueryTelemetryEntry>;
  devicesByType?: Record<string, number>;
  browsersByName?: Record<string, number>;
  referrersBySource?: Record<string, number>;
  dailyStats?: Record<string, DailyTelemetryEntry>;
  recentEvents: {
    type: 'play' | 'playback_error' | 'download_success' | 'download_error' | 'share' | 'search' | 'ad_tap';
    mediaId: string;
    detail?: string;
    countryCode?: string;
    timestamp: number;
  }[];
}

