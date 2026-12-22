import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  ExternalLink,
  Play,
  QrCode,
  Smartphone,
  X,
} from 'lucide-react';
import { LanguageCode, MediaItem } from '../types/media';
import { PWAInstallButton } from './PWAInstallButton';
import { getBestAppLaunchHref } from '../lib/deepLink';
import { TrailerModal } from './TrailerModal';

interface AppDownloadModalProps {
  item?: MediaItem;
  language: LanguageCode;
  isSaved?: boolean;
  onToggleSave?: (mediaId: string) => void;
  appOnlyMode?: boolean;
  onClose: () => void;
}

interface GitHubLatestRelease {
  tagName: string | null;
  name: string;
  publishedAt: string | null;
  releaseUrl: string;
  releasesPageUrl: string;
  apkDownloadUrl: string;
  apkName: string | null;
  apkSizeBytes: number | null;
  hasDirectApk: boolean;
}

const GITHUB_RELEASES_URL = 'https://github.com/baynith1/Nelitv/releases';
const GITHUB_LATEST_URL = 'https://github.com/baynith1/Nelitv/releases/latest';

function formatBytesToMb(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const AppDownloadModal: React.FC<AppDownloadModalProps> = ({
  item,
  language,
  isSaved = false,
  onToggleSave,
  appOnlyMode = false,
  onClose,
}) => {
  const isSw = language === 'sw';
  const hasEpisodes = Boolean(item?.episodes && item.episodes.length > 0);
  const [copied, setCopied] = useState(false);
  const [qrMode, setQrMode] = useState<'apk' | 'watch'>('apk');
  const [showTrailer, setShowTrailer] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [releaseInfo, setReleaseInfo] = useState<GitHubLatestRelease>({
    tagName: null,
    name: 'NeliPlay Android App',
    publishedAt: null,
    releaseUrl: GITHUB_LATEST_URL,
    releasesPageUrl: GITHUB_RELEASES_URL,
    apkDownloadUrl: GITHUB_LATEST_URL,
    apkName: null,
    apkSizeBytes: null,
    hasDirectApk: false,
  });

  const watchUrl = item ? `${window.location.origin}/watch/${encodeURIComponent(item.watchId)}` : '';
  const appDeepLink = item
    ? getBestAppLaunchHref({
        kind: 'watch',
        token: item.watchId,
        shareId: item.shareId,
      })
    : '';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/app/latest-release')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GitHubLatestRelease | null) => {
        if (!cancelled && data?.apkDownloadUrl) {
          setReleaseInfo(data);
        }
      })
      .catch(() => {
        // Keep GitHub releases fallback URLs
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const qrTargetUrl =
    qrMode === 'watch' && watchUrl ? watchUrl : releaseInfo.apkDownloadUrl || GITHUB_LATEST_URL;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrTargetUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0A0A0F',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [qrTargetUrl]);

  const handleCopyLink = async (target: string) => {
    try {
      await navigator.clipboard?.writeText(target);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleOpenInApp = () => {
    if (!appDeepLink) return;
    window.location.href = appDeepLink;
    if (watchUrl) void handleCopyLink(watchUrl);
  };

  const apkSizeLabel = formatBytesToMb(releaseInfo.apkSizeBytes);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isSw ? 'Pakua App ya NeliPlay' : 'Download NeliPlay App'}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-3 sm:p-4 backdrop-blur-sm select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-2xl border border-white/15 bg-[#12121A] p-4 sm:p-6 shadow-2xl space-y-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F41E83]/18 border border-[#F41E83]/40 text-[#F41E83]">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white">
                {appOnlyMode
                  ? isSw
                    ? 'Inapatikana Kwenye App Pekee'
                    : 'Only Available in App'
                  : item
                  ? hasEpisodes
                    ? isSw
                      ? 'Pakua Vipindi Kwenye App Yetu'
                      : 'Download Episodes in Our App'
                    : isSw
                    ? 'Pakua Filamu Hii Kwenye App Yetu'
                    : 'Download This Movie in Our App'
                  : isSw
                  ? 'Pakua App ya NeliPlay (Android)'
                  : 'Get NeliPlay Android App'}
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {appOnlyMode && item
                  ? isSw
                    ? `${item.title} haichezwi kwenye web — fungua au pakua App kutazama.`
                    : `${item.title} is only available to watch inside the NeliPlay App.`
                  : item
                  ? `${item.title}${hasEpisodes ? ` · ${item.episodes?.length} Episodes` : ''}`
                  : releaseInfo.tagName
                  ? `GitHub Latest Release · ${releaseInfo.tagName}${apkSizeLabel ? ` · ${apkSizeLabel}` : ''}`
                  : 'Scan QR code or install directly from GitHub Releases'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white transition-colors shrink-0 min-h-[36px] min-w-[36px] flex items-center justify-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* QR Code + Direct GitHub Install Card */}
        <div className="rounded-xl bg-[#181822] border border-white/10 p-4 space-y-4">
          {!appOnlyMode && item && (
            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#101017] p-1 border border-white/8">
              <button
                type="button"
                onClick={() => setQrMode('apk')}
                className={`rounded-md px-2.5 py-2 text-xs font-semibold transition-colors ${
                  qrMode === 'apk'
                    ? 'bg-[#F41E83] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {isSw ? 'QR ya App (APK)' : 'App Install QR'}
              </button>
              <button
                type="button"
                onClick={() => setQrMode('watch')}
                className={`rounded-md px-2.5 py-2 text-xs font-semibold transition-colors ${
                  qrMode === 'watch'
                    ? 'bg-[#F41E83] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {isSw ? 'QR ya Filamu Hii' : 'Open Title QR'}
              </button>
            </div>
          )}

          {appOnlyMode && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-center text-xs leading-relaxed text-emerald-100">
              {isSw
                ? 'Kama tayari una App ya NeliPlay, ukibonyeza link itajifungua moja kwa moja kwenye App — hakuna haja ya kurudi kwenye web.'
                : 'Already have the NeliPlay App? Tapping the link opens automatically inside the app — no need to come back to the web.'}
            </div>
          )}

          <div className="flex flex-col items-center gap-4 text-center">
            {/* Scannable QR Code Centered */}
            <div className="flex flex-col items-center shrink-0">
              <div className="flex h-40 w-40 items-center justify-center rounded-xl bg-white p-2.5 shadow-lg ring-1 ring-white/20">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={
                      qrMode === 'watch' && item && !appOnlyMode
                        ? `QR code to open ${item.title} in NeliPlay App`
                        : 'QR code to download NeliPlay Android APK from GitHub latest release'
                    }
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <QrCode className="h-10 w-10 text-zinc-700" />
                )}
              </div>
              <span className="mt-2 text-xs font-medium text-zinc-400">
                {appOnlyMode
                  ? isSw
                    ? 'Scan QR kusakinisha NeliPlay App'
                    : 'Scan QR to install NeliPlay App'
                  : isSw
                  ? 'Scan kwa kamera ya simu'
                  : 'Scan with phone camera'}
              </span>
            </div>

            {/* Direct Install Details & Button */}
            <div className="w-full space-y-2.5">
              {!appOnlyMode && (
                <div className="space-y-1">
                  <p className="font-display text-sm font-bold text-white">
                    {qrMode === 'watch' && item
                      ? isSw
                        ? 'Fungua Filamu Moja kwa Moja'
                        : 'Jump Straight to This Title'
                      : isSw
                      ? 'Sakinisha Moja kwa Moja Kutoka GitHub'
                      : 'Direct Install from GitHub Latest Release'}
                  </p>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {qrMode === 'watch' && item
                      ? isSw
                        ? 'Scan QR kwenye simu yako kufungua filamu hii ndani ya NeliPlay App kwa upakuaji wa offline.'
                        : 'Scan this QR code on your phone to open this movie inside the NeliPlay App for offline download.'
                      : releaseInfo.tagName
                      ? isSw
                        ? `Toleo jipya (${releaseInfo.tagName})${apkSizeLabel ? ` · ${apkSizeLabel}` : ''} linapatikana kwa kupakua moja kwa moja.`
                        : `Latest release ${releaseInfo.tagName}${apkSizeLabel ? ` (${apkSizeLabel})` : ''} ready for direct Android APK install & offline downloads.`
                      : isSw
                      ? 'Scan QR au bonyeza kitufe hapa chini kupakua toleo jipya la NeliPlay App kutoka GitHub Releases.'
                      : 'Scan the QR code or tap below to install the latest NeliPlay Android release directly from GitHub.'}
                  </p>
                </div>
              )}

              <a
                href={releaseInfo.apkDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={releaseInfo.apkName || undefined}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF7A1A] via-[#F41E83] to-[#0099FF] hover:brightness-110 px-4 py-3 text-sm font-bold text-white shadow-lg transition-all min-h-[44px]"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>
                  {releaseInfo.hasDirectApk && releaseInfo.tagName
                    ? isSw
                      ? `Install NeliPlay App (${releaseInfo.tagName})`
                      : `Install NeliPlay App (${releaseInfo.tagName})`
                    : 'Install NeliPlay App'}
                </span>
              </a>

              {appOnlyMode && item && (
                <button
                  type="button"
                  onClick={() => setShowTrailer(true)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2 text-xs font-semibold text-zinc-200 transition-colors"
                >
                  <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
                  <span>{isSw ? 'Tazama Trailer Rasmi' : 'Watch Official Trailer'}</span>
                </button>
              )}

              {!appOnlyMode && (
                <a
                  href={releaseInfo.releasesPageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 text-[11px] font-medium text-zinc-400 hover:text-white transition-colors"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span className="truncate">github.com/baynith1/Nelitv/releases</span>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Extra Action Buttons (hidden in appOnlyMode so only QR + Install button appear) */}
        {!appOnlyMode && (
          <div className="space-y-2.5">
            {item && (
              <button
                type="button"
                onClick={handleOpenInApp}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F41E83] hover:bg-[#e01977] px-4 py-3 text-sm font-bold text-white transition-colors min-h-[44px]"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span>{isSw ? 'Fungua Kwenye NeliPlay App' : 'Open in NeliPlay App'}</span>
              </button>
            )}

            <PWAInstallButton variant="card" />

            <div className={`grid gap-2.5 ${item && onToggleSave ? 'grid-cols-1 min-[360px]:grid-cols-2' : 'grid-cols-1'}`}>
              {item && onToggleSave && (
                <button
                  type="button"
                  onClick={() => onToggleSave(item.id)}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1A24] hover:bg-[#232330] border border-white/10 px-3 py-2.5 text-xs font-semibold text-zinc-200 transition-colors min-h-[42px]"
                >
                  {isSaved ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Bookmark className="h-3.5 w-3.5 text-[#F41E83] shrink-0" />
                  )}
                  <span className="truncate">
                    {isSaved ? (isSw ? 'Imehifadhiwa' : 'In My List') : (isSw ? 'Weka My List' : 'Save to My List')}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleCopyLink(qrTargetUrl)}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1A24] hover:bg-[#232330] border border-white/10 px-3 py-2.5 text-xs font-semibold text-zinc-200 transition-colors min-h-[42px]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-[#0099FF] shrink-0" />
                )}
                <span className="truncate">
                  {copied
                    ? isSw
                      ? 'Imenakiliwa'
                      : 'Link Copied'
                    : qrMode === 'watch' && item
                    ? isSw
                      ? 'Nakili Link ya Filamu'
                      : 'Copy Watch Link'
                    : isSw
                    ? 'Nakili Link ya APK'
                    : 'Copy Release Link'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {showTrailer && item && (
        <TrailerModal
          item={item}
          language={language}
          onPlayMovie={() => setShowTrailer(false)}
          onOpenDetails={() => setShowTrailer(false)}
          onClose={() => setShowTrailer(false)}
        />
      )}
    </div>
  );
};
