export type LanguageCode = 'en' | 'sw' | 'fr' | 'es' | 'pt' | 'ar' | 'zh' | 'hi' | 'ko' | 'de';

export type PageView = 'home' | 'movies' | 'series' | 'live' | 'saved' | 'search' | 'admin';

export type MediaKind = 'movie' | 'series';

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
  | 'Drama';

export type AudioFilterKey = 'all' | 'swahili' | 'original' | 'dual';

export interface CatalogFilterState {
  country: string;
  genre: string;
  year: string;
  audio: AudioFilterKey;
}

export interface CastMember {
  id: string;
  name: string;
  roleSw: string;
  roleEn: string;
  profileImage?: string;
  palette: [string, string];
}

export interface Episode {
  id: string;
  season: number;
  number: number;
  titleSw: string;
  titleEn: string;
  durationMinutes: number;
  synopsisSw: string;
  synopsisEn: string;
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
  id: 'main' | 'sw';
  label: string;
  languageName: string;
  streamUrl: string;
  bunnyLibraryId?: string;
  bunnyVideoId?: string;
  isSwahiliNarrated?: boolean;
}

export interface MediaItem {
  id: string;
  contentId: string;
  watchId: string;
  shareId: string;
  tmdbId?: number;
  imdbId?: string;
  kind: MediaKind;
  title: string;
  subtitleSw?: string;
  subtitleEn?: string;
  year: number;
  country: string;
  genres: string[];
  language: string;
  swahiliNarrated?: boolean;
  rating: number;
  votes: string;
  durationMinutes: number;
  durationLabel: string;
  ageRating: string;
  synopsisSw: string;
  synopsisEn: string;
  image?: string;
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
  cast: CastMember[];
  episodes?: Episode[];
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
  shortCode: string;
  streamTag: 'news' | 'sports' | 'music' | 'cinema' | 'kids' | 'general';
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
}
