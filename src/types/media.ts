export type LanguageCode = 'en' | 'sw' | 'fr' | 'es' | 'pt' | 'ar' | 'zh' | 'hi' | 'ko' | 'de';

export type PageView =
  | 'home'
  | 'movies'
  | 'series'
  | 'anime'
  | 'short_drama'
  | 'cast'
  | 'live'
  | 'saved'
  | 'search'
  | 'embed'
  | 'admin';

export type MediaKind = 'movie' | 'series';

export type ContentCategory = 'movie' | 'series' | 'anime' | 'short_drama';

export type GenreKey =
  | 'All'
  | 'Action'
  | 'Animation'
  | 'Thriller'
  | 'Crime'
  | 'War'
  | 'Sci-Fi'
  | 'Comedy'
  | 'Adventure'
  | 'Horror'
  | 'Drama'
  | 'Romance'
  | 'Fantasy'
  | 'Documentary';

export type AudioFilterKey = 'all' | 'swahili' | 'original' | 'dual';

export interface CatalogFilterState {
  country: string;
  genre: string;
  year: string;
  audio: AudioFilterKey;
  contentType?: 'all' | ContentCategory;
}

export interface AdSkipConfig {
  hasEmbeddedAd: boolean;
  adDurationSeconds: number;
  skipWindowSeconds: number;
  skipTargetSeconds: number;
}

export interface CastMember {
  id: string;
  name: string;
  roleSw: string;
  roleEn: string;
  profileImage?: string;
  palette: [string, string];
}

export type CastCategoryId =
  | 'all'
  | 'featured'
  | 'trending'
  | 'action'
  | 'asian'
  | 'drama_romance'
  | 'anime'
  | 'directors'
  | 'swahili_africa';

export interface CastDirectoryEntry {
  id: string;
  tmdbPersonId?: number;
  name: string;
  roleEn: string;
  roleSw: string;
  knownForDepartment?: string;
  profileImage?: string;
  popularity?: number;
  categories: string[];
  knownTitles: string[];
  playableCount: number;
  playableWatchIds?: string[];
  placeOfBirth?: string | null;
  birthday?: string | null;
  biography?: string;
}

export interface Episode {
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

export interface SubtitleCue {
  startSec: number;
  endSec: number;
  sw: string;
  en: string;
}

export interface ArtworkTheme {
  gradientFrom: string;
  gradientVia: string;
  gradientTo: string;
  accent: string;
  motif: 'horizon' | 'city' | 'rings' | 'ocean' | 'canopy' | 'storm';
}

export interface AudioTrackOption {
  id: string;
  label: string;
  languageName: string;
  streamUrl: string;
  bunnyLibraryId?: string;
  bunnyVideoId?: string;
  isSwahiliNarrated?: boolean;
  versionLabel?: string;
  audioLanguage?: string;
  languageConfirmed?: boolean;
  isOriginalAudio?: boolean;
  isDubbed?: boolean;
  subtitleLanguage?: string;
  providerName?: string;
  sourceStatus?: 'active' | 'unavailable' | 'checking';
  episodes?: Episode[];
}

export interface PlaybackVersion {
  versionId: string;
  canonicalMovieId: string;
  tmdbId?: number;
  providerMovieId: string;
  providerName: string;
  watchId?: string;
  shareId?: string;
  streamUrl: string;
  episodes?: Episode[];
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

export interface MediaItem {
  id: string;
  order?: number;
  contentId: string;
  sourceId?: string;
  watchId: string;
  shareId: string;
  alternativeIds?: string[];
  tmdbId?: number;
  imdbId?: string;
  kind: MediaKind;
  contentType?: ContentCategory;
  categoryLabel?: string;
  title: string;
  originalTitle?: string;
  alternativeTitles?: string[];
  subtitleSw?: string;
  subtitleEn?: string;
  year: number;
  country: string;
  genres: string[];
  language: string;
  originalLanguage?: string;
  languageConfirmed?: boolean;
  swahiliNarrated?: boolean;
  isDualAudio?: boolean;
  rating: number;
  votes: string;
  durationMinutes: number;
  durationLabel: string;
  ageRating: string;
  synopsisSw: string;
  synopsisEn: string;
  originalSynopsis?: string;
  image?: string;
  providerPoster?: string;
  backdropImage?: string;
  artworkTheme: ArtworkTheme;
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
  audioTracks?: AudioTrackOption[];
  playbackVersions?: PlaybackVersion[];
  cast: CastMember[];
  actorNames?: string[];
  episodes?: Episode[];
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
  verifiedContentType?: ContentCategory;
  explicitContentReviewStatus?: 'approved' | 'manual_review' | 'rejected';
  catalogueEligibility?: 'eligible' | 'review_required' | 'excluded';
  reviewReason?: string;
  adConfig?: AdSkipConfig;
  appOnly?: boolean;
  updatedAt?: number;
  subtitles: SubtitleCue[];
}

export interface LiveChannel {
  id: string;
  contentId: string;
  watchId: string;
  shareId: string;
  name: string;
  country?: string;
  categorySw: string;
  categoryEn: string;
  currentShowSw: string;
  currentShowEn: string;
  nextShowSw: string;
  nextShowEn: string;
  descriptionSw: string;
  descriptionEn: string;
  viewers: string;
  previewImage: string;
  streamUrl: string;
  streamType?: 'auto' | 'hls' | 'dash' | 'mp4';
  shortCode: string;
  streamTag: 'news' | 'music' | 'cinema' | 'kids' | 'general';
}

export interface WatchProgressEntry {
  mediaId: string;
  episodeId?: string;
  currentTimeSec: number;
  durationSec: number;
  updatedAt: number;
}

export type VideoQualityPref = 'Auto' | '1080p' | '720p' | '480p';
export type SubtitlePref = 'off' | LanguageCode;

export interface UserPreferences {
  defaultQuality: VideoQualityPref;
  defaultSubtitle: SubtitlePref;
  autoplayNext: boolean;
  countryCode?: string | null;
  countryConfirmed?: boolean;
  festiveThemeEnabled?: boolean;
  welcomeShown?: boolean;
  accountWelcomeShown?: boolean;
  dismissedHolidays?: string[];
}
