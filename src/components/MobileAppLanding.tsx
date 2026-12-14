import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Globe,
  Monitor,
  QrCode,
  ShieldCheck,
  Tv,
  WifiOff,
  Zap,
} from 'lucide-react';
import { LanguageCode, LiveChannel, MediaItem } from '../types/media';
import { NeliBrandWordmark, NeliLogoMark, PosterVisual } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';
import {
  DeepLinkTarget,
  attemptAutoLaunchNeliPlayApp,
  getBestAppLaunchHref,
  parseCurrentDeepLinkTarget,
} from '../lib/deepLink';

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

interface MobileAppLandingProps {
  catalog: MediaItem[];
  language: LanguageCode;
  deepLinkItem?: MediaItem | null;
  deepLinkChannel?: LiveChannel | null;
  resolvingDeepLink?: boolean;
  onChangeLanguage: (lang: LanguageCode) => void;
  onVisitWebsite?: () => void;
}

const GITHUB_RELEASES_URL = 'https://github.com/baynith1/Nelitv/releases';
const GITHUB_LATEST_URL = 'https://github.com/baynith1/Nelitv/releases/latest';

function formatBytesToMb(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const MobileAppLanding: React.FC<MobileAppLandingProps> = ({
  catalog,
  language,
  deepLinkItem,
  deepLinkChannel,
  resolvingDeepLink = false,
  onChangeLanguage,
  onVisitWebsite,
}) => {
  const isSw = language === 'sw';
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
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

  const activeDeepLinkTarget = useMemo<DeepLinkTarget | null>(() => {
    if (deepLinkChannel) {
      return {
        kind: 'live',
        token: deepLinkChannel.watchId || deepLinkChannel.id,
        shareId: deepLinkChannel.shareId,
      };
    }
    if (deepLinkItem) {
      return {
        kind: 'watch',
        token: deepLinkItem.watchId || deepLinkItem.id,
        shareId: deepLinkItem.shareId,
      };
    }
    return parseCurrentDeepLinkTarget();
  }, [deepLinkChannel, deepLinkItem]);

  useEffect(() => {
    if (!activeDeepLinkTarget || resolvingDeepLink) return;
    attemptAutoLaunchNeliPlayApp(activeDeepLinkTarget);
  }, [activeDeepLinkTarget, resolvingDeepLink]);

  const appLaunchHref = useMemo(() => {
    if (!activeDeepLinkTarget) return 'neliplay://';
    return getBestAppLaunchHref(activeDeepLinkTarget);
  }, [activeDeepLinkTarget]);

  const qrTargetUrl = releaseInfo.apkDownloadUrl || GITHUB_LATEST_URL;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrTargetUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#09090D',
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

  const passingPosters = useMemo(() => {
    const withArt = catalog.filter((m) => Boolean(m.image || m.backdropImage));
    const uniqueByTitle: MediaItem[] = [];
    const seen = new Set<string>();
    for (const m of withArt) {
      const key = m.title.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueByTitle.push(m);
      if (uniqueByTitle.length >= 12) break;
    }
    return uniqueByTitle.length > 0 ? uniqueByTitle : catalog.slice(0, 10);
  }, [catalog]);

  const apkSizeLabel = formatBytesToMb(releaseInfo.apkSizeBytes);
  const currentWebsiteDisplay =
    typeof window !== 'undefined'
      ? `${window.location.host}${window.location.pathname}`
      : 'neliplay.tv';

  const handleCopyWebsiteUrl = async () => {
    try {
      await navigator.clipboard?.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2400);
    } catch {
      // Ignore clipboard error
    }
  };

  const features = useMemo(
    () => [
      {
        icon: <WifiOff className="h-4.5 w-4.5 text-[#F41E83]" />,
        title: isSw ? 'Pakua & Tazama Offline' : 'Offline Movie Downloads',
        desc: isSw
          ? 'Hifadhi filamu na vipindi kamili kwenye simu yako kutazama bila intaneti.'
          : 'Save full movies and series episodes directly to your Android phone for offline viewing.',
      },
      {
        icon: <Film className="h-4.5 w-4.5 text-zinc-200" />,
        title: isSw ? 'Swahili & Filamu za Dunia' : 'Swahili Narrated & Global Hits',
        desc: isSw
          ? 'Filamu zilizotafsiriwa Kiswahili, Series, Anime na Short Dramas mpya kila siku.'
          : 'Watch DJ-narrated Swahili movies alongside Hollywood, Korean, Anime & Short Dramas.',
      },
      {
        icon: <Zap className="h-4.5 w-4.5 text-emerald-400" />,
        title: isSw ? 'Player ya Kasi (HD / 4K)' : 'Fast HD Adaptive Player',
        desc: isSw
          ? 'Inaongeza kasi ya buffer, uchaguzi wa sauti na tafsiri za lugha 10.'
          : 'Built-in Buffer Speed Booster, dual audio switch, and 10-language captions.',
      },
      {
        icon: <Tv className="h-4.5 w-4.5 text-sky-400" />,
        title: isSw ? 'Live TV & TV Casting' : 'Live TV & Smart Casting',
        desc: isSw
          ? 'Tazama vituo vya Live TV 24/7 au tuma picha moja kwa moja kwenye Smart TV.'
          : 'Stream 24/7 Live TV channels or cast directly to Chromecast and Smart TVs.',
      },
    ],
    [isSw]
  );

  return (
    <div className="min-h-[100dvh] bg-[#09090D] text-zinc-100 flex flex-col select-none overflow-x-clip no-scrollbar touch-pan-y">
      {/* Compact Top Bar */}
      <header className="relative z-30 w-full border-b border-white/8 bg-[#09090D]/95 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-4">
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <NeliLogoMark size={28} className="rounded-lg" />
            <NeliBrandWordmark className="text-lg" />
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setLangMenuOpen((prev) => !prev)}
              aria-label="Language"
              aria-expanded={langMenuOpen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/8 hover:bg-white/14 px-3 py-1.5 text-xs font-semibold text-zinc-200 whitespace-nowrap shrink-0 min-h-[38px] transition-colors"
            >
              <Globe className="h-3.5 w-3.5 text-[#F41E83]" />
              <span>{language === 'sw' ? 'Swahili' : 'English'}</span>
            </button>

            {langMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-40 rounded-xl border border-white/12 bg-[#14141D] p-1 shadow-2xl z-40"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onChangeLanguage('en');
                    setLangMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium ${
                    language === 'en' ? 'bg-[#F41E83] text-white font-semibold' : 'text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  <span>English</span>
                  {language === 'en' && <Check className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onChangeLanguage('sw');
                    setLangMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium ${
                    language === 'sw' ? 'bg-[#F41E83] text-white font-semibold' : 'text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  <span>Kiswahili</span>
                  {language === 'sw' && <Check className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-5 pb-8 space-y-6">
        {/* Resolving Shared Link Banner */}
        {resolvingDeepLink && !deepLinkItem && !deepLinkChannel && (
          <section
            aria-live="polite"
            className="rounded-xl border border-white/12 bg-[#111117] p-4 shadow-2xl flex items-center gap-3"
          >
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#F41E83] border-t-transparent shrink-0" />
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-white">
                {isSw ? 'Inafungua link kwenye NeliPlay...' : 'Opening shared link on NeliPlay...'}
              </p>
              <p className="text-xs text-zinc-400">
                {isSw
                  ? 'Tunahakikisha kama una App ya NeliPlay kwenye simu yako.'
                  : 'Checking for installed NeliPlay App on your device.'}
              </p>
            </div>
          </section>
        )}

        {/* Shared Live Channel Spotlight */}
        {deepLinkChannel && (
          <section
            aria-label={deepLinkChannel.name}
            className="rounded-xl border border-white/12 bg-[#111117] p-4 shadow-2xl space-y-4"
          >
            <div className="flex gap-3.5 items-center">
              <div className="w-24 aspect-video shrink-0 overflow-hidden rounded-lg bg-[#181820] ring-1 ring-white/12 shadow-lg">
                <img
                  src={deepLinkChannel.previewImage}
                  alt={deepLinkChannel.name}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F41E83]">
                  {isSw ? 'Umetumiwa Chaneli ya Live TV' : 'Shared Live TV Channel'}
                </p>
                <h2 className="font-display text-lg font-bold tracking-tight text-white leading-snug line-clamp-1">
                  {deepLinkChannel.name}
                </h2>
                <p className="text-xs text-zinc-400 line-clamp-2">
                  {isSw ? deepLinkChannel.descriptionSw : deepLinkChannel.descriptionEn}
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-0.5">
              <a
                href={appLaunchHref}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-4 py-3 text-sm font-bold text-white shadow-lg transition-colors min-h-[46px]"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span>{isSw ? 'Fungua Ndani ya NeliPlay App' : 'Open Directly in NeliPlay App'}</span>
              </a>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                {onVisitWebsite && (
                  <button
                    type="button"
                    onClick={onVisitWebsite}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-white text-[#09090D] hover:bg-zinc-200 px-3 py-2.5 text-xs font-bold min-h-[42px] transition-colors"
                  >
                    <Tv className="h-3.5 w-3.5 shrink-0" />
                    <span>{isSw ? 'Tazama Kwenye Simu' : 'Watch Live Here'}</span>
                  </button>
                )}

                <a
                  href={releaseInfo.apkDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={releaseInfo.apkName || undefined}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/14 bg-white/8 hover:bg-white/14 px-3 py-2.5 text-xs font-semibold text-white min-h-[42px] transition-colors"
                >
                  <Download className="h-3.5 w-3.5 text-[#F41E83] shrink-0" />
                  <span>{isSw ? 'Pakua App (APK)' : 'Download APK'}</span>
                </a>
              </div>
            </div>
          </section>
        )}

        {/* Shared Title Poster Spotlight (shown when visitor opens a WhatsApp / Facebook / QR link) */}
        {deepLinkItem && (
          <section
            aria-label={deepLinkItem.title}
            className="rounded-xl border border-white/12 bg-[#111117] p-4 shadow-2xl space-y-4"
          >
            <div className="flex gap-3.5 items-start">
              <div className="w-24 sm:w-28 aspect-[2/3] shrink-0 overflow-hidden rounded-lg bg-[#181820] ring-1 ring-white/12 shadow-lg">
                <PosterVisual item={deepLinkItem} variant="poster" priority />
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F41E83]">
                  {isSw ? 'Umetumiwa Filamu / Kipindi' : 'Shared Title on NeliPlay'}
                </p>
                <h2 className="font-display text-lg font-bold tracking-tight text-white leading-snug line-clamp-2">
                  {deepLinkItem.title}
                </h2>
                <p className="text-xs text-zinc-400 truncate">
                  {deepLinkItem.year} · {deepLinkItem.genres[0]} · {deepLinkItem.country}
                  {deepLinkItem.durationLabel ? ` · ${deepLinkItem.durationLabel}` : ''}
                </p>
                <p className="text-xs text-zinc-300 leading-relaxed line-clamp-3">
                  {isSw ? deepLinkItem.synopsisSw : deepLinkItem.synopsisEn}
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-0.5">
              <a
                href={appLaunchHref}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-4 py-3 text-sm font-bold text-white shadow-lg transition-colors min-h-[46px]"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span>
                  {isSw ? 'Fungua Moja kwa Moja Ndani ya App' : 'Open Directly in NeliPlay App'}
                </span>
              </a>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                <a
                  href={releaseInfo.apkDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={releaseInfo.apkName || undefined}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/14 bg-white/8 hover:bg-white/14 px-3 py-2.5 text-xs font-semibold text-white min-h-[42px] transition-colors"
                >
                  <Download className="h-3.5 w-3.5 text-[#F41E83] shrink-0" />
                  <span>{isSw ? 'Pakua NeliPlay App' : 'Download APK'}</span>
                </a>

                {onVisitWebsite ? (
                  <button
                    type="button"
                    onClick={onVisitWebsite}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-white text-[#09090D] hover:bg-zinc-200 px-3 py-2.5 text-xs font-bold min-h-[42px] transition-colors"
                  >
                    <Globe className="h-3.5 w-3.5 shrink-0" />
                    <span>{isSw ? 'Tazama Hapa' : 'Watch on Web'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCopyWebsiteUrl}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-white text-[#09090D] hover:bg-zinc-200 px-3 py-2.5 text-xs font-bold min-h-[42px] transition-colors"
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                    <span>{copiedUrl ? 'Copied' : isSw ? 'Nakili Link' : 'Website URL'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-md border border-white/8 bg-[#0B0B10] px-3 py-1.5 text-[11px] text-zinc-400">
                <span className="truncate font-mono-tabular">{currentWebsiteDisplay}</span>
                <button
                  type="button"
                  onClick={handleCopyWebsiteUrl}
                  className="shrink-0 font-semibold text-zinc-200 hover:text-white"
                >
                  {copiedUrl ? (isSw ? 'Imenakiliwa' : 'Copied') : isSw ? 'Nakili' : 'Copy'}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* App Download Card: Logo + App Name + Direct Install + QR Code Beside */}
        <section
          aria-label={isSw ? 'Pakua NeliPlay App' : 'Download NeliPlay App'}
          className="rounded-xl border border-white/10 bg-[#111117] p-4 sm:p-5 shadow-xl"
        >
          <div className="space-y-4">
            {/* App Name + Logo + QR Code Side-by-Side */}
            <div className="grid grid-cols-1 min-[350px]:grid-cols-[1fr_auto] items-center gap-3.5">
              <div className="min-w-0 space-y-2.5">
                <div className="flex items-center gap-3">
                  <NeliLogoMark size={52} className="rounded-xl ring-1 ring-white/15" />
                  <div className="min-w-0">
                    <h1 className="font-display text-2xl font-extrabold tracking-tight text-white leading-none">
                      NeliPlay
                    </h1>
                    <p className="mt-1.5 text-xs text-zinc-400">
                      Android APK
                      <span aria-hidden="true"> · </span>
                      {releaseInfo.tagName || 'Latest'}
                      {apkSizeLabel ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono-tabular">{apkSizeLabel}</span>
                        </>
                      ) : null}
                    </p>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed [text-wrap:balance]">
                  {isSw
                    ? 'Tazama na pakua filamu, series, Swahili narrated na Live TV bure kwenye simu yako ya Android.'
                    : 'Official Android app for HD movies, Swahili narrated hits, short dramas, anime & Live TV.'}
                </p>
              </div>

              {/* QR Code Beside App Header */}
              <div className="flex flex-col items-center justify-self-center min-[350px]:justify-self-end shrink-0">
                <div className="flex h-[102px] w-[102px] min-[400px]:h-[112px] min-[400px]:w-[112px] items-center justify-center rounded-lg bg-white p-1.5 shadow-md ring-1 ring-white/15">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Scan QR code to install NeliPlay Android APK"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <QrCode className="h-8 w-8 text-zinc-700" />
                  )}
                </div>
                <span className="mt-1.5 text-[10px] font-medium text-zinc-400 whitespace-nowrap">
                  {isSw ? 'Scan kusakinisha' : 'Scan to install'}
                </span>
              </div>
            </div>

            {/* Direct Install CTA */}
            <div className="space-y-2.5 pt-1">
              <a
                href={releaseInfo.apkDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={releaseInfo.apkName || undefined}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] active:scale-[0.99] px-5 py-3.5 text-sm font-bold text-white shadow-lg transition-all min-h-[48px]"
              >
                <Download className="h-4.5 w-4.5 shrink-0" />
                <span>
                  {releaseInfo.hasDirectApk && releaseInfo.tagName
                    ? isSw
                      ? `Pakua App Sasa (${releaseInfo.tagName})`
                      : `Official Download (${releaseInfo.tagName})`
                    : isSw
                    ? 'Pakua App Moja kwa Moja'
                    : 'Direct Install NeliPlay APK'}
                </span>
              </a>

              <PWAInstallButton variant="card" />

              <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>{isSw ? 'Salama · Bure 100%' : 'Verified GitHub Release · Free'}</span>
                </span>
                <a
                  href={releaseInfo.releasesPageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-zinc-300 hover:text-white underline-offset-2 hover:underline"
                >
                  <span>Releases</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Passing Movie Posters Strip */}
        <section aria-label={isSw ? 'Filamu zinazopatikana' : 'Featured inside NeliPlay App'} className="space-y-2.5">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="font-display text-sm font-bold text-white">
              {isSw ? 'Filamu & Series Ndani ya App' : 'Streaming Inside NeliPlay'}
            </h2>
            <span className="text-xs text-zinc-400">
              {isSw ? 'Mpya kila siku' : 'Updated daily'}
            </span>
          </div>

          <div className="-mx-4 overflow-hidden py-1 select-none touch-pan-y">
            <div className="flex w-max animate-poster-marquee gap-2.5 px-4">
              {[...passingPosters, ...passingPosters].map((item, idx) => (
                <div
                  key={`${item.id}-${idx}`}
                  className="relative w-[104px] shrink-0 aspect-[2/3] overflow-hidden rounded-lg bg-[#15151E] shadow-md"
                >
                  <PosterVisual item={item} variant="poster" priority={idx < 6} />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-transparent" />
                  <div className="absolute bottom-1.5 left-1.5 right-1.5">
                    <p className="font-display text-[11px] font-bold text-white line-clamp-1">
                      {item.title}
                    </p>
                    <p className="text-[9px] text-zinc-300 truncate">
                      {item.year} · {item.genres[0]}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* App Features List (clean hairline dividers instead of boxed icon cards) */}
        <section aria-label={isSw ? 'Sifa za App' : 'App Features'} className="space-y-2">
          <h2 className="font-display text-sm font-bold text-white px-0.5">
            {isSw ? 'Kwanini NeliPlay App?' : 'Why Get the NeliPlay App'}
          </h2>

          <div className="divide-y divide-white/8 border-y border-white/8">
            {features.map((feat) => (
              <div key={feat.title} className="flex items-start gap-3 py-3">
                <span className="mt-0.5 flex h-7 w-7 items-center justify-center shrink-0">
                  {feat.icon}
                </span>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="font-display text-xs sm:text-sm font-semibold text-white leading-snug">
                    {feat.title}
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">{feat.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom Prompt: Access Full Website on Desktop or Visit Website */}
        <section
          aria-label={isSw ? 'Fungua tovuti kwenye kompyuta' : 'Desktop Website Access'}
          className="rounded-xl border border-white/10 bg-[#111117] p-4 space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/6 text-zinc-100">
              <Monitor className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="font-display text-sm font-bold text-white">
                {isSw
                  ? 'Unataka kutumia tovuti kamili?'
                  : 'Access Full Website on Desktop'}
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {isSw
                  ? 'Kwa matumizi bora ya skrini kubwa kwenye browser, fungua tovuti hii ukitumia kompyuta (Desktop / Laptop) au endelea kwenye tovuti moja kwa moja.'
                  : 'For the full widescreen catalog in your browser, open this website on a Desktop or Laptop computer, or visit the web player below.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {onVisitWebsite && (
              <button
                type="button"
                onClick={onVisitWebsite}
                className="flex-1 min-w-[140px] flex items-center justify-center gap-2 rounded-lg bg-white text-[#09090D] hover:bg-zinc-200 px-4 py-2.5 text-xs font-bold min-h-[42px] transition-colors"
              >
                <Globe className="h-3.5 w-3.5 shrink-0" />
                <span>{isSw ? 'Fungua Tovuti' : 'Visit Website'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyWebsiteUrl}
              className="flex-1 min-w-[160px] flex items-center justify-center gap-2 rounded-lg border border-white/12 bg-white/6 hover:bg-white/12 px-4 py-2.5 text-xs font-semibold text-zinc-200 min-h-[42px] transition-colors"
            >
              {copiedUrl ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>{isSw ? 'Link imenakiliwa' : 'Link copied'}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-zinc-300 shrink-0" />
                  <span>{isSw ? 'Nakili Link kwa Kompyuta' : 'Copy Desktop Link'}</span>
                </>
              )}
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/8 bg-[#09090D] px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-[11px] text-zinc-500">
        NeliPlay · Official Android Release · Best viewed on Desktop for Web Streaming
      </footer>
    </div>
  );
};
