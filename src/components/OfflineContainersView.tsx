import React from 'react';
import { Download, Play, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { LanguageCode, MediaItem } from '../types/media';
import { OfflineMediaRecord } from '../lib/offlineDownloads';
import { NeliLogoMark, PosterVisual } from './BrandMark';

interface OfflineContainersViewProps {
  records: OfflineMediaRecord[];
  language: LanguageCode;
  onPlayOffline: (item: MediaItem, episodeId?: string) => void;
  onRemoveOffline: (mediaId: string, episodeId?: string) => void;
  onRetryConnection: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Cached';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

export const OfflineContainersView: React.FC<OfflineContainersViewProps> = ({
  records,
  language,
  onPlayOffline,
  onRemoveOffline,
  onRetryConnection,
}) => {
  const isSw = language === 'sw';
  const skeletonSlots = Array.from({ length: 6 });

  return (
    <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-14 space-y-8 select-none">
      {/* YouTube-Style Offline Status Container Card */}
      <div className="rounded-2xl border border-white/10 bg-[#121218] p-4 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-xl">
        <div className="flex items-start sm:items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-400">
            <WifiOff className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white">
              {isSw ? 'Uko Nje ya Mtandao (Offline)' : "You're offline"}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-xl">
              {isSw
                ? 'Tazama filamu ulizopakua hapa chini, au unganisha mtandao kuona orodha yote.'
                : 'Watch your downloaded movies and episodes below, or reconnect to load live feeds.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRetryConnection}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-5 py-2.5 text-xs sm:text-sm font-bold text-white shrink-0 transition-colors min-h-[42px]"
        >
          <RefreshCw className="h-4 w-4" />
          <span>{isSw ? 'Jaribu Kuunganisha' : 'Retry Connection'}</span>
        </button>
      </div>

      {/* Offline Downloaded Movies Container */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Download className="h-4 w-4 text-[#F41E83]" />
            <span>
              {isSw ? 'Vipakuliwa Vyako Offline' : 'Offline Downloads'} ({records.length})
            </span>
          </h2>
        </div>

        {records.length > 0 ? (
          <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
            {records.map(({ recordKey, item, episodeId, episodeNumber, sizeBytes, hasPlayableVideo }) => (
              <article
                key={recordKey}
                className="group flex flex-col rounded-xl bg-[#14141C] border border-white/10 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => onPlayOffline(item, episodeId)}
                  className="relative aspect-[9/16] w-full overflow-hidden bg-[#181822] text-left"
                >
                  <PosterVisual item={item} variant="poster" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30" />
                  <div className="absolute top-2 left-2">
                    <NeliLogoMark size={18} className="rounded" />
                  </div>
                  <span className="absolute top-2 right-2 rounded bg-emerald-600/90 px-1.5 py-0.5 text-[9px] font-bold text-white">
                    {episodeNumber !== undefined ? `Ep ${episodeNumber} · ` : ''}
                    {formatBytes(sizeBytes)}
                  </span>
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F41E83] text-white shadow-xl group-hover:scale-105 transition-transform">
                      <Play className="h-5 w-5 fill-white ml-0.5" />
                    </span>
                  </span>
                </button>
                <div className="p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display text-xs font-semibold text-white truncate">
                      {item.title}
                    </p>
                    <p className="text-[10px] text-zinc-400 truncate">
                      {episodeNumber !== undefined
                        ? `Episode ${episodeNumber}`
                        : hasPlayableVideo
                        ? isSw
                          ? 'Tayari Offline'
                          : 'Ready Offline'
                        : isSw
                        ? 'Taarifa Offline'
                        : 'Saved Card'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveOffline(item.id, episodeId)}
                    aria-label={`Remove ${item.title}`}
                    className="rounded-md p-1.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-400 transition-colors shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-white/12 bg-[#111117] p-6 text-center space-y-1.5">
            <p className="font-display text-sm font-semibold text-zinc-200">
              {isSw
                ? 'Hujapakua filamu bado kwa matumizi ya offline.'
                : 'No downloaded movies saved yet.'}
            </p>
            <p className="text-xs text-zinc-500">
              {isSw
                ? 'Ukiwa mtandaoni, bonyeza Download kwenye filamu yoyote ili uiangalie bila intaneti.'
                : 'When online, tap Download on any movie to watch it here offline.'}
            </p>
          </div>
        )}
      </div>

      {/* YouTube-Style Placeholder Feed Containers While Offline */}
      <div className="space-y-3" aria-hidden="true">
        <div className="h-5 w-44 rounded-md bg-white/8" />
        <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
          {skeletonSlots.map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="aspect-[9/16] w-full rounded-xl bg-[#14141B] border border-white/6" />
              <div className="h-3.5 w-4/5 rounded bg-white/8" />
              <div className="h-3 w-1/2 rounded bg-white/5" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
