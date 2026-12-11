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
import { LanguageCode, MediaItem } from '../types/media';
import { NeliBrandWordmark, NeliLogoMark, PosterVisual } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';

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
  onChangeLanguage: (lang: LanguageCode) => void;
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
  onChangeLanguage,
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

  const qrTargetUrl = releaseInfo.apkDownloadUrl || GITHUB_LATEST_URL;

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrTargetUrl, {
      width: 240,
      margin: 1,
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
        icon: <Film className="h-4.5 w-4.5 text-[#FF7A1A]" />,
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
        icon: <Tv className="h-4.5 w-4.5 text-[#0099FF]" />,
        title: isSw ? 'Live TV & TV Casting' : 'Live TV & Smart Casting',
        desc: isSw
          ? 'Tazama vituo vya Live TV 24/7 au tuma picha moja kwa moja kwenye Smart TV.'
          : 'Stream 24/7 Live TV channels or cast directly to Chromecast and Smart TVs.',
      },
    ],
    [isSw]
  );

  return (
    <div className="min-h-[100dvh] bg-[#0A0A0F] text-zinc-100 flex flex-col select-none overflow-x-clip no-scrollbar touch-pan-y">
      {/* Compact Top Bar */}
      <header className="relative z-30 w-full border-b border-white/8 bg-[#0A0A0F]/95 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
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
        {/* VidMate-style App Download Hero Card: Logo + App Name + Direct Install + QR Code Beside */}
        <section
          aria-label={isSw ? 'Pakua NeliPlay App' : 'Download NeliPlay App'}
          className="relative overflow-hidden rounded-2xl border border-white/12 bg-gradient-to-b from-[#151520] to-[#0F0F16] p-4 sm:p-5 shadow-2xl"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-20 h-52 w-52 rounded-full bg-[#F41E83]/18 blur-3xl"
          />

          <div className="relative z-10 space-y-4">
            {/* App Name + Logo + QR Code Side-by-Side */}
            <div className="grid grid-cols-1 min-[350px]:grid-cols-[1fr_auto] items-center gap-3.5">
              <div className="min-w-0 space-y-2.5">
                <div className="flex items-center gap-3">
                  <NeliLogoMark size={52} className="rounded-2xl shadow-lg ring-1 ring-white/20" />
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
                <div className="flex h-[102px] w-[102px] min-[400px]:h-[112px] min-[400px]:w-[112px] items-center justify-center rounded-xl bg-white p-1.5 shadow-lg ring-1 ring-white/20">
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
                className="flex w-full items-center justify-center gap-2 rounded-xl neli-gradient-bg hover:brightness-110 active:scale-[0.99] px-5 py-3.5 text-sm font-extrabold text-white shadow-lg transition-all min-h-[48px]"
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

              {deepLinkItem && (
                <a
                  href={`neliplay://watch/${encodeURIComponent(deepLinkItem.watchId)}`}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#F41E83]/45 bg-[#F41E83]/15 hover:bg-[#F41E83]/25 px-4 py-2.5 text-xs font-bold text-white min-h-[44px] transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[#F41E83] shrink-0" />
                  <span className="truncate">
                    {isSw
                      ? `Fungua "${deepLinkItem.title}" ndani ya App`
                      : `Open "${deepLinkItem.title}" in App`}
                  </span>
                </a>
              )}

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
                  className="relative w-[104px] shrink-0 aspect-[2/3] overflow-hidden rounded-xl border border-white/10 bg-[#15151E] shadow-md"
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

        {/* App Features Grid */}
        <section aria-label={isSw ? 'Sifa za App' : 'App Features'} className="space-y-3">
          <h2 className="font-display text-sm font-bold text-white px-0.5">
            {isSw ? 'Kwanini NeliPlay App?' : 'Why Get the NeliPlay App'}
          </h2>

          <div className="grid grid-cols-1 min-[390px]:grid-cols-2 gap-2.5">
            {features.map((feat) => (
              <div
                key={feat.title}
                className="rounded-xl border border-white/10 bg-[#12121A] p-3.5 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/6 shrink-0">
                    {feat.icon}
                  </span>
                  <h3 className="font-display text-xs sm:text-sm font-bold text-white leading-snug">
                    {feat.title}
                  </h3>
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">{feat.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom Prompt: Ask User to Access Full Website on Desktop */}
        <section
          aria-label={isSw ? 'Fungua tovuti kwenye kompyuta' : 'Desktop Website Access'}
          className="rounded-2xl border border-white/12 bg-[#12121A] p-4 space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 border border-white/10 text-zinc-100">
              <Monitor className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="font-display text-sm font-bold text-white">
                {isSw
                  ? 'Unataka kutumia tovuti kamili?'
                  : 'Access Full Website on Desktop'}
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {isSw
                  ? 'Kwenye simu unapakua App ya NeliPlay pekee. Ili kuvinjari na kutazama moja kwa moja kwenye browser, tafadhali fungua tovuti hii ukitumia kompyuta (Desktop / Laptop) au washa "Desktop site" kwenye browser yako.'
                  : 'Mobile web serves the official NeliPlay App installer only. To browse and stream the full movie catalog directly in your browser, please open this website on a Desktop or Laptop computer.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyWebsiteUrl}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/6 hover:bg-white/12 px-4 py-2.5 text-xs font-semibold text-zinc-200 min-h-[42px] transition-colors"
          >
            {copiedUrl ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>{isSw ? 'Link ya tovuti imenakiliwa' : 'Website link copied for Desktop'}</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-zinc-300 shrink-0" />
                <span>{isSw ? 'Nakili Link kwa ajili ya Kompyuta' : 'Copy Website Link for Desktop'}</span>
              </>
            )}
          </button>
        </section>
      </main>

      <footer className="border-t border-white/8 bg-[#08080C] px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-[11px] text-zinc-500">
        NeliPlay · Official Android Release · Best viewed on Desktop for Web Streaming
      </footer>
    </div>
  );
};
