import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckSquare,
  Download,
  Pause,
  Play,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Episode, LanguageCode, MediaItem } from '../types/media';
import { DownloadTask, makeOfflineRecordKey, OfflineMediaRecord } from '../lib/offlineDownloads';

interface EpisodeDownloadModalProps {
  item: MediaItem;
  episodes: Episode[];
  language: LanguageCode;
  offlineRecords: OfflineMediaRecord[];
  onContinueDownload: (selectedEpisodes: Episode[]) => void;
  onClose: () => void;
}

export const EpisodeDownloadModal: React.FC<EpisodeDownloadModalProps> = ({
  item,
  episodes,
  language,
  offlineRecords,
  onContinueDownload,
  onClose,
}) => {
  const isSw = language === 'sw';
  const savedKeys = useMemo(
    () => new Set(offlineRecords.map((r) => r.recordKey)),
    [offlineRecords]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    episodes
      .filter((ep) => !savedKeys.has(makeOfflineRecordKey(item.id, ep.id)))
      .map((ep) => ep.id)
  );

  const allSelected = selectedIds.length === episodes.length && episodes.length > 0;

  const toggleEpisode = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  };

  const selectAll = () => setSelectedIds(episodes.map((ep) => ep.id));
  const deselectAll = () => setSelectedIds([]);

  const selectedList = useMemo(
    () => episodes.filter((ep) => selectedIds.includes(ep.id)),
    [episodes, selectedIds]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isSw ? 'Pakua Vipindi' : 'Download Episodes'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 select-none"
    >
      <div className="w-full max-w-xl rounded-2xl border border-white/15 bg-[#12121A] shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 sm:gap-4 border-b border-white/10 p-4 sm:p-5">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#F41E83]">
              {isSw ? 'Pakua Vipindi Offline' : 'Batch Episode Download'}
            </p>
            <h2 className="mt-0.5 font-display text-lg sm:text-xl font-extrabold text-white truncate">
              {item.title}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              {selectedIds.length} {isSw ? 'kati ya' : 'of'} {episodes.length}{' '}
              {isSw ? 'vipindi vimechaguliwa' : 'episodes selected'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/8 text-zinc-300 hover:bg-white/15 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Select All / Deselect All Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#161621] px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={selectAll}
              disabled={allSelected}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/15 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
            >
              <CheckSquare className="h-3.5 w-3.5 text-[#F41E83]" />
              <span>{isSw ? 'Chagua Zote' : 'Select All'}</span>
            </button>
            <button
              type="button"
              onClick={deselectAll}
              disabled={selectedIds.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/15 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors"
            >
              <Square className="h-3.5 w-3.5" />
              <span>{isSw ? 'Ondoa Zote' : 'Deselect All'}</span>
            </button>
          </div>

          <span className="rounded bg-[#F41E83]/20 border border-[#F41E83]/35 px-2.5 py-1 text-xs font-bold text-[#F41E83] font-mono-tabular">
            {selectedIds.length} Selected
          </span>
        </div>

        {/* Episode Checklist */}
        <div className="flex-1 overflow-y-auto divide-y divide-white/6 px-3 sm:px-5 py-2">
          {episodes.map((ep) => {
            const checked = selectedIds.includes(ep.id);
            const alreadySaved = savedKeys.has(makeOfflineRecordKey(item.id, ep.id));
            return (
              <label
                key={ep.id}
                className="flex items-center justify-between gap-3 py-3 cursor-pointer hover:bg-white/[0.02] rounded-lg px-2 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleEpisode(ep.id)}
                    className="h-4.5 w-4.5 rounded accent-[#F41E83] cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-white truncate">
                      S{ep.season}·E{ep.number} — {language === 'sw' ? ep.titleSw : ep.titleEn}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {ep.durationMinutes}m · {ep.streamUrl ? 'HLS / Video Ready' : 'No stream URL'}
                    </p>
                  </div>
                </div>

                {alreadySaved && (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-bold text-emerald-300 shrink-0">
                    <Check className="h-3 w-3" />
                    {isSw ? 'Imehifadhiwa' : 'Saved'}
                  </span>
                )}
              </label>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 sm:gap-3 border-t border-white/10 bg-[#151520] px-4 sm:px-5 py-3.5 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-semibold text-zinc-200 transition-colors min-h-[42px]"
          >
            {isSw ? 'Ghairi' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={selectedList.length === 0}
            onClick={() => onContinueDownload(selectedList)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] disabled:opacity-40 px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors min-h-[42px]"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>
              {isSw
                ? `Endelea Kupakua (${selectedList.length})`
                : `Continue Download (${selectedList.length})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface DownloadQueuePanelProps {
  tasks: DownloadTask[];
  language: LanguageCode;
  onPause: (key: string) => void;
  onResume: (key: string) => void;
  onRetry: (key: string) => void;
  onCancel: (key: string) => void;
  onClearFinished: () => void;
}

function formatMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const DownloadQueuePanel: React.FC<DownloadQueuePanelProps> = ({
  tasks,
  language,
  onPause,
  onResume,
  onRetry,
  onCancel,
  onClearFinished,
}) => {
  if (tasks.length === 0) return null;
  const isSw = language === 'sw';
  const activeCount = tasks.filter(
    (t) => t.status === 'queued' || t.status === 'downloading'
  ).length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const overallPct = Math.round(
    tasks.reduce((sum, t) => sum + t.progressPct, 0) / Math.max(1, tasks.length)
  );

  return (
    <div className="rounded-xl border border-white/10 bg-[#13131B] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <Download className="h-4 w-4 text-[#F41E83]" />
            <span>
              {isSw ? 'Foleni ya Kupakua' : 'Download Queue'} ({completedCount}/{tasks.length})
            </span>
          </h3>
          <p className="text-[11px] text-zinc-400">
            {activeCount > 0
              ? `${activeCount} active · Overall ${overallPct}%`
              : `Overall ${overallPct}%`}
          </p>
        </div>

        <button
          type="button"
          onClick={onClearFinished}
          className="inline-flex items-center gap-1 rounded-md bg-white/8 hover:bg-white/15 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{isSw ? 'Safisha Zilizokamilika' : 'Clear Finished'}</span>
        </button>
      </div>

      {/* Overall progress bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full bg-gradient-to-r from-[#F41E83] to-[#FF7A1A] transition-all duration-200"
          style={{ width: `${overallPct}%` }}
        />
      </div>

      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
        {tasks.map((task) => (
          <div
            key={task.key}
            className="rounded-lg border border-white/8 bg-[#191924] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white truncate">
                  {task.title}
                  {task.episodeLabel ? ` · ${task.episodeLabel}` : ''}
                </p>
                <span className="text-[11px] font-mono-tabular text-zinc-300 shrink-0">
                  {task.progressPct}% {task.downloadedBytes > 0 ? `(${formatMb(task.downloadedBytes)})` : ''}
                </span>
              </div>

              <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full transition-all ${
                    task.status === 'failed'
                      ? 'bg-rose-500'
                      : task.status === 'completed'
                      ? 'bg-emerald-500'
                      : task.status === 'paused'
                      ? 'bg-amber-400'
                      : 'bg-[#F41E83]'
                  }`}
                  style={{ width: `${task.progressPct}%` }}
                />
              </div>

              {task.errorMessage && (
                <p className="flex items-center gap-1 text-[11px] text-rose-300">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  <span className="truncate">{task.errorMessage}</span>
                </p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {(task.status === 'downloading' || task.status === 'queued') && (
                <button
                  type="button"
                  onClick={() => onPause(task.key)}
                  aria-label="Pause"
                  className="rounded-md bg-white/10 hover:bg-white/20 p-1.5 text-zinc-200"
                >
                  <Pause className="h-3.5 w-3.5" />
                </button>
              )}
              {task.status === 'paused' && (
                <button
                  type="button"
                  onClick={() => onResume(task.key)}
                  aria-label="Resume"
                  className="rounded-md bg-white/10 hover:bg-white/20 p-1.5 text-emerald-300"
                >
                  <Play className="h-3.5 w-3.5" />
                </button>
              )}
              {task.status === 'failed' && (
                <button
                  type="button"
                  onClick={() => onRetry(task.key)}
                  aria-label="Retry"
                  className="rounded-md bg-white/10 hover:bg-white/20 p-1.5 text-amber-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onCancel(task.key)}
                aria-label="Cancel"
                className="rounded-md bg-white/10 hover:bg-rose-500/20 p-1.5 text-zinc-300 hover:text-rose-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
