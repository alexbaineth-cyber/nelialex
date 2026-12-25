import React, { useState } from 'react';
import {
  Bookmark,
  Captions,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  History,
  Info,
  Keyboard,
  Lock,
  LogIn,
  LogOut,
  PartyPopper,
  RefreshCw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  LanguageCode,
  MediaItem,
  PageView,
  SubtitlePref,
  UserPreferences,
  VideoQualityPref,
  WatchProgressEntry,
} from '../types/media';
import { INTERNATIONAL_LANGUAGES, UI_COPY } from '../data/translations';
import { DownloadTask, OfflineMediaRecord } from '../lib/offlineDownloads';
import { MediaCard } from './MediaCard';
import { PWAInstallButton } from './PWAInstallButton';
import { DownloadQueuePanel } from './EpisodeDownloadModal';
import { AgeVerificationModal } from './AgeVerificationModal';
import {
  lockAgeAccess,
  setParentalPin,
  useAgeVerification,
} from '../lib/ageVerification';
import { DesktopAppInfo, DesktopUpdateState } from '../types/desktop';
import { AdsterraResponsiveLeaderboard } from './AdsterraAds';
import { COUNTRY_OPTIONS as CELEBRATION_COUNTRY_OPTIONS } from '../lib/celebrations';

type AccountTab = 'list' | 'history' | 'downloads' | 'settings';

interface SavedViewProps {
  catalog: MediaItem[];
  language: LanguageCode;
  detectedCountryName?: string | null;
  user: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
  savedIds: string[];
  downloadedIds: string[];
  offlineRecords?: OfflineMediaRecord[];
  downloadTasks?: DownloadTask[];
  onPauseDownloadTask?: (key: string) => void;
  onResumeDownloadTask?: (key: string) => void;
  onRetryDownloadTask?: (key: string) => void;
  onCancelDownloadTask?: (key: string) => void;
  onClearFinishedDownloads?: () => void;
  watchProgress: WatchProgressEntry[];
  preferences: UserPreferences;
  onUpdatePreferences: (prefs: UserPreferences) => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  onUseDetectedLanguage?: () => void;
  onNavigate: (page: PageView) => void;
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem, episodeId?: string) => void;
  onToggleSave: (mediaId: string) => void;
  onRemoveDownload: (mediaId: string, episodeId?: string) => void;
  onSaveFileToDevice?: (item: MediaItem, episodeId?: string) => void;
  onRemoveHistoryItem: (mediaId: string) => void;
  onClearHistory: () => void;
}

const KEYBOARD_SHORTCUTS = [
  { keys: 'Space / K', action: 'Play / Pause' },
  { keys: 'J / L', action: 'Rewind / Forward 10 seconds' },
  { keys: '← / →', action: 'Rewind / Forward 5 seconds' },
  { keys: '↑ / ↓', action: 'Volume Up / Down 5%' },
  { keys: 'M', action: 'Mute / Unmute' },
  { keys: 'F', action: 'Toggle Fullscreen' },
  { keys: 'C', action: 'Toggle Auto Captions (CC)' },
  { keys: '0 – 9', action: 'Jump to 0% – 90% of video' },
  { keys: '< / >', action: 'Decrease / Increase speed' },
  { keys: 'Home / End', action: 'Jump to start / end' },
];

export const SavedView: React.FC<SavedViewProps> = ({
  catalog,
  language,
  detectedCountryName,
  user,
  onSignIn,
  onSignOut,
  savedIds,
  downloadedIds,
  offlineRecords = [],
  downloadTasks = [],
  onPauseDownloadTask,
  onResumeDownloadTask,
  onRetryDownloadTask,
  onCancelDownloadTask,
  onClearFinishedDownloads,
  watchProgress,
  preferences,
  onUpdatePreferences,
  onChangeLanguage,
  onUseDetectedLanguage,
  onNavigate,
  onOpenDetails,
  onPlay,
  onToggleSave,
  onRemoveDownload,
  onSaveFileToDevice,
  onRemoveHistoryItem,
  onClearHistory,
}) => {
  const t = UI_COPY[language].saved;
  const [activeTab, setActiveTab] = useState<AccountTab>('list');
  const ageState = useAgeVerification();
  const [showAgeModal, setShowAgeModal] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [pinMessage, setPinMessage] = useState<string | null>(null);
  const [desktopInfo, setDesktopInfo] = useState<DesktopAppInfo | null>(null);
  const [desktopUpdate, setDesktopUpdate] = useState<DesktopUpdateState | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);

  React.useEffect(() => {
    const bridge = window.neliplayDesktop;
    if (!bridge?.isDesktop) return;
    bridge.getAppInfo?.().then(setDesktopInfo).catch(() => {});
    bridge.getUpdateState?.().then(setDesktopUpdate).catch(() => {});
    const unsub = bridge.onUpdateStateChange?.((st) => setDesktopUpdate(st));
    return () => {
      unsub?.();
    };
  }, []);

  const savedMedia = catalog.filter((item) => savedIds.includes(item.id));
  const downloadedMedia = catalog.filter((item) => downloadedIds.includes(item.id));
  const historyPairs = watchProgress
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((entry) => {
      const media = catalog.find((m) => m.id === entry.mediaId);
      return media ? { media, entry } : null;
    })
    .filter((pair): pair is { media: MediaItem; entry: WatchProgressEntry } => pair !== null);

  const totalMinutesWatched = Math.round(
    watchProgress.reduce((acc, entry) => acc + entry.currentTimeSec / 60, 0)
  );

  return (
    <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-12 space-y-7 select-none">
      {/* Clean Editorial Member / Watchlist Card */}
      <div className="rounded-xl bg-[#13131A] border border-white/10 p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {user ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Google User'}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="h-18 w-18 rounded-full object-cover ring-2 ring-[#F41E83]/60 shrink-0"
                />
              ) : (
                <div className="flex h-18 w-18 items-center justify-center rounded-full bg-[#F41E83] text-white font-display font-extrabold text-2xl shrink-0">
                  {(user.displayName || user.email || 'N')[0].toUpperCase()}
                </div>
              )}

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                    {user.displayName || 'NeliPlay Member'}
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded bg-white/8 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#F41E83]" />
                    <span>Google Verified</span>
                  </span>
                </div>
                <p className="text-sm text-zinc-400">{user.email}</p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F41E83]/20 border border-[#F41E83]/45 text-[#F41E83] shrink-0">
                <Bookmark className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {t.myListTab}
                </h1>
                <p className="text-xs sm:text-sm text-zinc-400">
                  {language === 'sw'
                    ? 'Filamu na mfululizo uliyohifadhi kwenye kifaa hiki. Ingia na Google ili kusawazisha kwenye vifaa vyote.'
                    : 'Your saved movies & series on this device. Sign in with Google anytime to sync across devices.'}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label={t.languageLabel}
              value={language}
              onChange={(e) => onChangeLanguage(e.target.value as LanguageCode)}
              className="rounded-lg border border-white/15 bg-[#1B1B24] px-3 py-2 text-xs sm:text-sm font-medium text-white focus:border-[#F41E83] focus:outline-none min-h-[42px]"
            >
              {INTERNATIONAL_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeName} ({lang.englishName})
                </option>
              ))}
            </select>

            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 border border-white/10 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors min-h-[42px]"
              >
                <LogOut className="h-4 w-4" />
                <span>{t.signOut}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-4 py-2 text-xs sm:text-sm font-bold text-white transition-colors min-h-[42px]"
              >
                <LogIn className="h-4 w-4" />
                <span>{language === 'sw' ? 'Ingia na Google' : 'Sync with Google'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Member Quick Stats Grid (Clickable Tab Triggers) */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-6 border-t border-white/8">
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className="rounded-lg bg-[#181820] hover:bg-[#20202B] border border-white/6 p-3.5 text-left transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{t.myListTab}</span>
              <Bookmark className="h-4 w-4 text-[#F41E83]" />
            </div>
            <p className="mt-1.5 font-display text-2xl font-bold text-white font-mono-tabular">
              {savedMedia.length}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className="rounded-lg bg-[#181820] hover:bg-[#20202B] border border-white/6 p-3.5 text-left transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{t.historyTab}</span>
              <History className="h-4 w-4 text-sky-400" />
            </div>
            <p className="mt-1.5 font-display text-2xl font-bold text-white font-mono-tabular">
              {historyPairs.length}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('downloads')}
            className="rounded-lg bg-[#181820] hover:bg-[#20202B] border border-white/6 p-3.5 text-left transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{t.downloadsTab}</span>
              <Download className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-1.5 font-display text-2xl font-bold text-white font-mono-tabular">
              {downloadedMedia.length}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="rounded-lg bg-[#181820] hover:bg-[#20202B] border border-white/6 p-3.5 text-left transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Watch Time</span>
              <Clock className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-1.5 font-display text-2xl font-bold text-white font-mono-tabular">
              {totalMinutesWatched}m
            </p>
          </button>
        </div>
      </div>

      {/* Personal Account Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/8 pb-3">
        <div role="tablist" className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'list'}
            onClick={() => setActiveTab('list')}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs sm:text-sm font-medium min-h-[40px] whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'list'
                ? 'bg-[#F41E83] text-white font-bold'
                : 'bg-[#16161B] text-zinc-300 hover:text-white'
            }`}
          >
            <Bookmark className="h-4 w-4" />
            <span>
              {t.myListTab} ({savedMedia.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs sm:text-sm font-medium min-h-[40px] whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'history'
                ? 'bg-[#F41E83] text-white font-bold'
                : 'bg-[#16161B] text-zinc-300 hover:text-white'
            }`}
          >
            <History className="h-4 w-4" />
            <span>
              {t.historyTab} ({historyPairs.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'downloads'}
            onClick={() => setActiveTab('downloads')}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs sm:text-sm font-medium min-h-[40px] whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'downloads'
                ? 'bg-[#F41E83] text-white font-bold'
                : 'bg-[#16161B] text-zinc-300 hover:text-white'
            }`}
          >
            <Download className="h-4 w-4" />
            <span>
              {t.downloadsTab} ({downloadedMedia.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'settings'}
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs sm:text-sm font-medium min-h-[40px] whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'settings'
                ? 'bg-[#F41E83] text-white font-bold'
                : 'bg-[#16161B] text-zinc-300 hover:text-white'
            }`}
          >
            <Settings className="h-4 w-4" />
            <span>{t.settingsTab}</span>
          </button>
        </div>

        {activeTab === 'history' && historyPairs.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#16161B] px-3 py-2 text-xs font-medium text-zinc-300 hover:text-rose-400 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t.clearHistory}</span>
          </button>
        )}
      </div>

      {/* Tab 1: My List */}
      {activeTab === 'list' &&
        (savedMedia.length > 0 ? (
          <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
            {savedMedia.map((item) => (
              <MediaCard
                key={item.id}
                item={item}
                catalog={catalog}
                language={language}
                isSaved={true}
                onOpenDetails={onOpenDetails}
                onPlay={onPlay}
                onToggleSave={onToggleSave}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-[#141418] py-16 px-6 text-center">
            <p className="font-display text-lg font-semibold text-white">{t.emptyList}</p>
            <p className="mt-1 text-sm text-zinc-400 max-w-md mx-auto">{t.emptyListHint}</p>
            <button
              type="button"
              onClick={() => onNavigate('movies')}
              className="mt-5 inline-flex items-center rounded-md bg-[#F41E83] hover:bg-[#e01977] px-5 py-2.5 text-sm font-bold text-white min-h-[44px]"
            >
              {t.exploreMovies}
            </button>
          </div>
        ))}

      {/* Tab 2: Watch History */}
      {activeTab === 'history' &&
        (historyPairs.length > 0 ? (
          <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
            {historyPairs.map(({ media, entry }) => (
              <div key={`${media.id}-${entry.episodeId || 'movie'}`} className="relative group/item">
                <MediaCard
                  item={media}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(media.id)}
                  progress={entry}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
                <button
                  type="button"
                  onClick={() => onRemoveHistoryItem(media.id)}
                  aria-label={`Remove ${media.title} from history`}
                  className="absolute top-1.5 right-1.5 z-30 flex h-7 w-7 items-center justify-center rounded-full bg-black/85 text-zinc-100 hover:bg-rose-600 hover:text-white opacity-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/item:opacity-100 transition-opacity shadow-md"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-[#141418] py-16 px-6 text-center">
            <p className="font-display text-lg font-semibold text-white">{t.emptyHistory}</p>
            <button
              type="button"
              onClick={() => onNavigate('movies')}
              className="mt-5 inline-flex items-center rounded-md bg-[#F41E83] hover:bg-[#e01977] px-5 py-2.5 text-sm font-bold text-white min-h-[44px]"
            >
              {t.exploreMovies}
            </button>
          </div>
        ))}

      {/* Tab 3: Downloads & Batch Queue */}
      {activeTab === 'downloads' && (
        <div className="space-y-6">
          {downloadTasks.length > 0 &&
            onPauseDownloadTask &&
            onResumeDownloadTask &&
            onRetryDownloadTask &&
            onCancelDownloadTask &&
            onClearFinishedDownloads && (
              <DownloadQueuePanel
                tasks={downloadTasks}
                language={language}
                onPause={onPauseDownloadTask}
                onResume={onResumeDownloadTask}
                onRetry={onRetryDownloadTask}
                onCancel={onCancelDownloadTask}
                onClearFinished={onClearFinishedDownloads}
              />
            )}

          {offlineRecords.length > 0 ? (
            <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
              {offlineRecords.map((rec) => (
                <div key={rec.recordKey} className="relative group/item">
                  <MediaCard
                    item={rec.item}
                    catalog={catalog}
                    language={language}
                    isSaved={savedIds.includes(rec.item.id)}
                    onOpenDetails={() => onPlay(rec.item, rec.episodeId)}
                    onPlay={(media) => onPlay(media, rec.episodeId)}
                    onToggleSave={onToggleSave}
                  />
                  {rec.episodeNumber !== undefined && (
                    <span className="pointer-events-none absolute top-7 left-1.5 z-20 rounded bg-[#0099FF] px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
                      Ep {rec.episodeNumber}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveDownload(rec.item.id, rec.episodeId)}
                    aria-label={`Remove ${rec.item.title} from downloads`}
                    className="absolute top-1.5 right-1.5 z-30 flex h-7 w-7 items-center justify-center rounded-full bg-black/85 text-zinc-100 hover:bg-rose-600 hover:text-white opacity-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/item:opacity-100 transition-opacity shadow-md"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                  {onSaveFileToDevice && (
                    <button
                      type="button"
                      onClick={() => onSaveFileToDevice(rec.item, rec.episodeId)}
                      aria-label={`Save ${rec.item.title} to device`}
                      title="Save video file to device"
                      className="mt-1.5 inline-flex w-full items-center justify-center gap-1 rounded bg-[#1B1B24] hover:bg-[#252532] py-1.5 text-[11px] font-medium text-zinc-200 transition-colors"
                    >
                      <Download className="h-3 w-3 text-[#0099FF]" />
                      <span>
                        {rec.sizeBytes > 0
                          ? `Save (${Math.max(1, Math.round(rec.sizeBytes / (1024 * 1024)))} MB)`
                          : 'Save File'}
                      </span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : downloadedMedia.length > 0 ? (
            <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
              {downloadedMedia.map((item) => (
                <div key={item.id} className="relative group/item">
                  <MediaCard
                    item={item}
                    catalog={catalog}
                    language={language}
                    isSaved={savedIds.includes(item.id)}
                    onOpenDetails={onOpenDetails}
                    onPlay={onPlay}
                    onToggleSave={onToggleSave}
                  />
                  <button
                    type="button"
                    onClick={() => onRemoveDownload(item.id)}
                    aria-label={`Remove ${item.title} from downloads`}
                    className="absolute top-1.5 right-1.5 z-30 flex h-7 w-7 items-center justify-center rounded-full bg-black/85 text-zinc-100 hover:bg-rose-600 hover:text-white opacity-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/item:opacity-100 transition-opacity shadow-md"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl bg-[#141418] border border-white/8 py-12 px-6 text-center max-w-xl mx-auto space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#F41E83]/18 border border-[#F41E83]/35 text-[#F41E83]">
                <Smartphone className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <p className="font-display text-lg font-bold text-white">
                  {language === 'sw'
                    ? 'Pakua na Tazama Offline Kwenye NeliPlay App'
                    : 'Download & Watch Offline in the NeliPlay App'}
                </p>
                <p className="text-xs sm:text-sm text-zinc-400">
                  {language === 'sw'
                    ? 'Upakuaji wa filamu na vipindi vingi vya HLS unafanya kazi ndani ya App ya NeliPlay. Hapa kwenye tovuti unaweza kutazama moja kwa moja.'
                    : 'Full movie and multi-episode offline downloads are supported natively inside the NeliPlay App. Stream smoothly online here anytime.'}
                </p>
              </div>
              <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-3">
                <div className="w-full sm:w-auto">
                  <PWAInstallButton variant="card" />
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('movies')}
                  className="inline-flex w-full sm:w-auto items-center justify-center rounded-lg bg-white/10 hover:bg-white/15 px-5 py-2.5 text-sm font-semibold text-white min-h-[42px]"
                >
                  {t.exploreMovies}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: 10 International Languages, Auto-Captions & YouTube Keyboard Shortcuts */}
      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            <div className="rounded-xl bg-[#131317] border border-white/8 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Globe className="h-5 w-5 text-[#F41E83]" />
                  <div>
                    <h2 className="font-display text-lg font-bold text-white">{t.languageLabel}</h2>
                    <p className="text-xs text-zinc-400">
                      {detectedCountryName
                        ? `${t.languageHint} · Country: ${detectedCountryName}`
                        : t.languageHint}
                    </p>
                  </div>
                </div>
                {detectedCountryName && onUseDetectedLanguage && (
                  <button
                    type="button"
                    onClick={onUseDetectedLanguage}
                    className="rounded-md bg-white/10 hover:bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 transition-colors"
                  >
                    Auto ({detectedCountryName})
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-2.5">
                {INTERNATIONAL_LANGUAGES.map((lang) => {
                  const selected = language === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => onChangeLanguage(lang.code)}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[#F41E83] bg-[#F41E83]/15 text-white'
                          : 'border-white/10 bg-[#191920] text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      <p className="font-display text-sm font-bold">{lang.nativeName}</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        {lang.englishName} · {lang.regionHint}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Country & Global Celebrations Preferences */}
            <div className="rounded-xl bg-[#131317] border border-white/8 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <PartyPopper className="h-5 w-5 text-[#F41E83]" />
                  <div>
                    <h2 className="font-display text-lg font-bold text-white">Country &amp; Celebrations</h2>
                    <p className="text-xs text-zinc-400">
                      Set your country for national holidays &amp; choose whether festive themes appear.
                    </p>
                  </div>
                </div>
                {preferences.countryConfirmed && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePreferences({
                        ...preferences,
                        countryCode: undefined,
                        countryConfirmed: false,
                      })
                    }
                    className="rounded-md bg-white/10 hover:bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 transition-colors"
                  >
                    Use Auto-Detected
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-400 mb-1.5">
                    Your Country (for local celebrations)
                  </label>
                  <select
                    value={preferences.countryConfirmed && preferences.countryCode ? preferences.countryCode : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      onUpdatePreferences({
                        ...preferences,
                        countryCode: val || undefined,
                        countryConfirmed: Boolean(val),
                      });
                    }}
                    className="w-full rounded-lg border border-white/15 bg-[#191920] px-3 py-2.5 text-xs text-white focus:border-[#F41E83] focus:outline-none"
                  >
                    <option value="">
                      Auto-Detected{detectedCountryName ? ` (${detectedCountryName})` : ''}
                    </option>
                    {CELEBRATION_COUNTRY_OPTIONS.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#191920] px-3.5 py-2.5 cursor-pointer self-end min-h-[42px]">
                  <span className="text-xs font-medium text-zinc-200">
                    Festive Themes &amp; Animations
                  </span>
                  <input
                    type="checkbox"
                    checked={preferences.festiveThemeEnabled !== false}
                    onChange={(e) =>
                      onUpdatePreferences({
                        ...preferences,
                        festiveThemeEnabled: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[#F41E83]"
                  />
                </label>
              </div>
            </div>

            {/* Keyboard Shortcuts Quick Reference */}
            <div className="rounded-xl bg-[#131317] border border-white/8 p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Keyboard className="h-5 w-5 text-[#0099FF]" />
                <div>
                  <h2 className="font-display text-lg font-bold text-white">Player Keyboard Shortcuts</h2>
                  <p className="text-xs text-zinc-400">
                    Works automatically while watching Movies or Live TV.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {KEYBOARD_SHORTCUTS.map((sc) => (
                  <div
                    key={sc.keys}
                    className="flex items-center justify-between gap-3 rounded-lg bg-[#191920] px-3.5 py-2.5 border border-white/5"
                  >
                    <span className="text-xs text-zinc-300">{sc.action}</span>
                    <kbd className="rounded bg-black/70 border border-white/15 px-2 py-0.5 text-[11px] font-mono-tabular font-semibold text-white shrink-0">
                      {sc.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl bg-[#131317] border border-white/8 p-6 space-y-5 h-fit">
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="h-5 w-5 text-zinc-300" />
              <h2 className="font-display text-lg font-bold text-white">{t.playbackPrefs}</h2>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-2">
                  Default Video Quality
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['Auto', '1080p', '720p', '480p'] as VideoQualityPref[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onUpdatePreferences({ ...preferences, defaultQuality: q })}
                      className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                        preferences.defaultQuality === q
                          ? 'bg-[#F41E83] text-white'
                          : 'bg-[#1B1B22] text-zinc-300 hover:text-white'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-400 mb-2">
                  <Captions className="h-3.5 w-3.5 text-[#F41E83]" />
                  <span>Default Auto-Caption Language (CC)</span>
                </label>
                <select
                  aria-label="Default Auto-Caption Language"
                  value={preferences.defaultSubtitle}
                  onChange={(e) =>
                    onUpdatePreferences({
                      ...preferences,
                      defaultSubtitle: e.target.value as SubtitlePref,
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#1B1B22] px-3 py-2.5 text-xs sm:text-sm font-medium text-white focus:border-[#F41E83] focus:outline-none"
                >
                  <option value="off">Off</option>
                  {INTERNATIONAL_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.nativeName} ({lang.englishName})
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center justify-between gap-4 rounded-lg bg-[#191920] p-3.5 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-white">Autoplay Next Episode</p>
                  <p className="text-xs text-zinc-400">
                    Automatically queue the next episode in series.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.autoplayNext}
                  onChange={(e) =>
                    onUpdatePreferences({ ...preferences, autoplayNext: e.target.checked })
                  }
                  className="h-5 w-5 accent-[#F41E83] rounded cursor-pointer"
                />
              </label>

              <div className="pt-2 border-t border-white/8">
                <PWAInstallButton variant="card" />
              </div>
            </div>

            {/* 18+ Adult Theme & Security Lock */}
            <div className="pt-4 border-t border-white/8 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-amber-400" />
                  <h3 className="text-sm font-bold text-white">
                    {language === 'sw' ? 'Ulinzi wa Adult Theme (18+)' : 'Adult Theme (18+) & Age Security'}
                  </h3>
                </div>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    ageState.verified
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {ageState.verified ? 'Verified 18+' : 'Locked'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {ageState.verified ? (
                  <button
                    type="button"
                    onClick={() => {
                      lockAgeAccess();
                      setPinMessage(
                        language === 'sw'
                          ? 'Maudhui ya 18+ yamefungwa tena.'
                          : '18+ Mature Cinema locked.'
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                  >
                    <Lock className="h-3.5 w-3.5 text-amber-400" />
                    <span>{language === 'sw' ? 'Funga 18+ Sasa' : 'Lock 18+ Access'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowAgeModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-black transition-colors"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{language === 'sw' ? 'Thibitisha Umri (18+)' : 'Verify Age (18+)'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinDraft}
                  onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder={
                    ageState.pinCode
                      ? 'Change 4-digit PIN'
                      : 'Set 4-digit Security PIN'
                  }
                  className="flex-1 rounded-md border border-white/12 bg-[#1B1B22] px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!/^\d{4}$/.test(pinDraft)) {
                      setPinMessage('Enter 4 numeric digits.');
                      return;
                    }
                    setParentalPin(pinDraft);
                    setPinDraft('');
                    setPinMessage('4-digit security PIN saved.');
                  }}
                  className="rounded-md bg-[#F41E83] hover:bg-[#e01977] px-3 py-1.5 text-xs font-bold text-white transition-colors"
                >
                  Save PIN
                </button>
                {ageState.pinCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setParentalPin(null);
                      setPinMessage('Security PIN cleared.');
                    }}
                    className="rounded-md bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs text-zinc-300 transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
              {pinMessage && <p className="text-[11px] text-zinc-400">{pinMessage}</p>}
            </div>

            {/* Settings > About NeliPlay & Desktop Auto-Updates */}
            <div className="pt-4 border-t border-white/8 space-y-3">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-bold text-white">About NeliPlay</h3>
              </div>
              <div className="rounded-lg bg-[#191920] border border-white/8 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between text-zinc-300">
                  <span>Application</span>
                  <span className="font-semibold text-white">
                    {desktopInfo?.isDesktop ? desktopInfo.appName : 'NeliPlay Web App'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-zinc-300">
                  <span>Current Version</span>
                  <span className="font-mono-tabular font-semibold text-white">
                    v{desktopUpdate?.currentVersion || desktopInfo?.version || '1.0.0'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-zinc-300">
                  <span>Live Sync Source</span>
                  <span className="text-emerald-400 font-medium">neliplay.ai.studio</span>
                </div>
              </div>

              {window.neliplayDesktop?.isDesktop && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={checkingUpdate}
                      onClick={async () => {
                        setCheckingUpdate(true);
                        setUpdateNotice(null);
                        try {
                          const res = await window.neliplayDesktop?.checkForUpdates?.();
                          if (res) setDesktopUpdate(res);
                        } catch {
                          setUpdateNotice('Unable to check updates right now.');
                        } finally {
                          setCheckingUpdate(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                      <span>Check for Desktop Updates</span>
                    </button>

                    {desktopUpdate?.status === 'downloaded' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await window.neliplayDesktop?.installUpdateNow?.();
                          if (res?.reason) setUpdateNotice(res.reason);
                        }}
                        className="rounded-md bg-[#F41E83] hover:bg-[#e01977] px-3 py-1.5 text-xs font-bold text-white transition-colors"
                      >
                        Restart & Install v{desktopUpdate.availableVersion}
                      </button>
                    )}
                  </div>

                  {desktopUpdate && (
                    <p className="text-[11px] text-zinc-400 leading-snug">
                      {desktopUpdate.status === 'checking' && 'Checking HTTPS update server...'}
                      {desktopUpdate.status === 'downloading' &&
                        `Downloading v${desktopUpdate.availableVersion} (${desktopUpdate.progressPercent}%)...`}
                      {desktopUpdate.status === 'downloaded' &&
                        `Update v${desktopUpdate.availableVersion} downloaded and ready to install.`}
                      {desktopUpdate.status === 'up-to-date' && 'You are running the latest desktop version.'}
                      {(desktopUpdate.status === 'error' || desktopUpdate.status === 'unsupported') &&
                        (desktopUpdate.error || 'Update status unavailable.')}
                    </p>
                  )}
                  {updateNotice && <p className="text-[11px] text-amber-300">{updateNotice}</p>}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showAgeModal && (
        <AgeVerificationModal
          language={language}
          onVerified={() => {
            setShowAgeModal(false);
            setPinMessage(
              language === 'sw'
                ? 'Uthibitisho wa miaka 18+ umekamilika.'
                : '18+ age verification completed.'
            );
          }}
          onClose={() => setShowAgeModal(false)}
        />
      )}

      <AdsterraResponsiveLeaderboard
        className="max-w-5xl mx-auto pt-4"
      />
    </section>
  );
};
