import React, { useEffect, useState } from 'react';
import { ExternalLink, MessageCircle, X } from 'lucide-react';
import { LanguageCode } from '../types/media';
import {
  CLASSIC_BRAND_DISPLAY_PHONE,
  TANZANIA_PLAYER_OVERLAY_AD,
  TANZANIA_SHOWCASE_POSTERS,
  TANZANIA_WIDE_BANNERS,
  TanzaniaSponsorAdItem,
  buildClassicBrandWhatsAppUrl,
} from '../data/tanzaniaAds';
import { trackSponsorAdClick } from '../lib/analytics';

interface TanzaniaBannerAdStripProps {
  visible: boolean;
  language: LanguageCode;
  placement: string;
  initialBannerIndex?: number;
  className?: string;
}

const AdImageWithFallback: React.FC<{
  ad: TanzaniaSponsorAdItem;
  aspectClass: string;
}> = ({ ad, aspectClass }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex w-full ${aspectClass} flex-col items-center justify-center bg-[#14141C] px-4 text-center`}
      >
        <p className="font-display text-sm sm:text-base font-bold text-white">{ad.title}</p>
        <p className="mt-1 text-xs text-zinc-400">
          WhatsApp {CLASSIC_BRAND_DISPLAY_PHONE}
        </p>
      </div>
    );
  }

  return (
    <div className={`relative w-full ${aspectClass} overflow-hidden bg-white`}>
      <img
        src={ad.imageUrl}
        alt={ad.alt}
        loading="lazy"
        draggable={false}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
      />
    </div>
  );
};

export const TanzaniaLeaderboardSlider728x90: React.FC<{
  visible: boolean;
  language: LanguageCode;
  placement: string;
  className?: string;
}> = ({ visible, language, placement, className = '' }) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [failedImg, setFailedImg] = useState(false);

  useEffect(() => {
    setFailedImg(false);
  }, [activeIndex]);

  useEffect(() => {
    if (!visible || isPaused || TANZANIA_WIDE_BANNERS.length <= 1) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % TANZANIA_WIDE_BANNERS.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [visible, isPaused]);

  if (!visible) return null;

  const currentAd = TANZANIA_WIDE_BANNERS[activeIndex] || TANZANIA_WIDE_BANNERS[0];
  const whatsappUrl = buildClassicBrandWhatsAppUrl(currentAd.whatsappPrefill);
  const isSw = language === 'sw';

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className={`w-full max-w-[728px] mx-auto ${className}`}
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-zinc-300/85">
        <span>{isSw ? 'Tangazo · Tanzania' : 'Sponsored · Tanzania'}</span>
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Slider ad">
          {TANZANIA_WIDE_BANNERS.map((banner, idx) => (
            <button
              key={banner.id}
              type="button"
              role="tab"
              aria-selected={idx === activeIndex}
              aria-label={`Slider banner ${idx + 1}`}
              onClick={() => setActiveIndex(idx)}
              className={`h-1.5 rounded-full transition-all ${
                idx === activeIndex
                  ? 'w-4 bg-[#25D366]'
                  : 'w-1.5 bg-white/30 hover:bg-white/55'
              }`}
            />
          ))}
        </div>
      </div>

      {/* True 728x90 px Leaderboard Slot on md+ and fluid width on mobile */}
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackSponsorAdClick(currentAd.id, placement)}
        aria-label={`${currentAd.title} — ${isSw ? 'Fungua WhatsApp' : 'Chat on WhatsApp'} ${CLASSIC_BRAND_DISPLAY_PHONE}`}
        className="group relative flex w-full max-w-[728px] h-[68px] min-[420px]:h-[76px] md:w-[728px] md:h-[90px] items-center justify-between overflow-hidden rounded-lg border border-white/20 hover:border-[#25D366] bg-white shadow-[0_10px_28px_rgba(0,0,0,0.55)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
      >
        {/* Crisp 3:1 Artwork Banner (Classic_Brand_Tanzania_Services_Banner_5f5625dc.png as Slide 1) */}
        <div className="relative h-full w-[204px] min-[420px]:w-[228px] md:w-[270px] shrink-0 overflow-hidden bg-white">
          {!failedImg ? (
            <img
              src={currentAd.imageUrl}
              alt={currentAd.alt}
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setFailedImg(true)}
              className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#DC1E28] px-2 text-center text-[11px] font-extrabold text-white">
              CLASSIC BRAND TZ
            </div>
          )}
        </div>

        {/* High-contrast 728x90 Leaderboard Copy & WhatsApp CTA */}
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2 sm:gap-3 px-2.5 sm:px-4 h-full bg-gradient-to-r from-white via-[#FFF7F7] to-[#FEF2F2] border-l border-rose-100">
          <div className="min-w-0">
            <p className="font-display text-[11px] sm:text-[13px] md:text-sm font-extrabold text-[#B91C1C] truncate leading-tight">
              Classic Brand Tanzania · Print | Brand | Design
            </p>
            <p className="mt-0.5 text-[10px] md:text-[11px] font-medium text-zinc-700 truncate">
              Stationery · T-Shirts · Banners · Graduation Sashes · BRELA/RITA/TRA
            </p>
            <p className="hidden md:block text-[10px] font-semibold text-zinc-500 truncate">
              {CLASSIC_BRAND_DISPLAY_PHONE} · Karibuni sana, pia tunafanya delivery
            </p>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#25D366] group-hover:bg-[#1fb858] px-2.5 sm:px-3.5 py-1.5 md:py-2 text-[10px] sm:text-xs font-extrabold text-[#072B14] shadow-sm whitespace-nowrap transition-colors">
            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{isSw ? 'WhatsApp' : 'WhatsApp'}</span>
          </span>
        </div>
      </a>
    </div>
  );
};

export const TanzaniaBannerAdStrip: React.FC<TanzaniaBannerAdStripProps> = ({
  visible,
  language,
  placement,
  initialBannerIndex = 0,
  className = '',
}) => {
  const [activeIndex, setActiveIndex] = useState(
    () => initialBannerIndex % TANZANIA_WIDE_BANNERS.length
  );
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (!visible || isPaused || TANZANIA_WIDE_BANNERS.length <= 1) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % TANZANIA_WIDE_BANNERS.length);
    }, 9500);
    return () => window.clearInterval(timer);
  }, [visible, isPaused]);

  if (!visible) return null;

  const currentAd = TANZANIA_WIDE_BANNERS[activeIndex] || TANZANIA_WIDE_BANNERS[0];
  const whatsappUrl = buildClassicBrandWhatsAppUrl(currentAd.whatsappPrefill);
  const isSw = language === 'sw';

  return (
    <section
      aria-label={isSw ? 'Tangazo la Partner Tanzania' : 'Tanzania Partner Sponsor'}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className={`w-full ${className}`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-zinc-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-zinc-300">
            {isSw ? 'Tangazo · Tanzania' : 'Sponsored · Tanzania'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate text-zinc-400">Classic Brand Tanzania</span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Partner banners">
            {TANZANIA_WIDE_BANNERS.map((banner, idx) => (
              <button
                key={banner.id}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                aria-label={`Ad ${idx + 1}`}
                onClick={() => setActiveIndex(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === activeIndex
                    ? 'w-5 bg-[#25D366]'
                    : 'w-1.5 bg-white/25 hover:bg-white/50'
                }`}
              />
            ))}
          </div>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackSponsorAdClick(currentAd.id, `${placement}_cta`)}
            className="inline-flex items-center gap-1 font-semibold text-[#25D366] hover:text-[#3ee37d] transition-colors whitespace-nowrap"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>{isSw ? 'Wasiliana WhatsApp' : 'Chat on WhatsApp'}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackSponsorAdClick(currentAd.id, placement)}
        aria-label={`${currentAd.title} — ${isSw ? 'Bonyeza kuwasiliana WhatsApp' : 'Tap to message on WhatsApp'} ${CLASSIC_BRAND_DISPLAY_PHONE}`}
        className="group block overflow-hidden rounded-xl border border-white/12 hover:border-[#25D366]/60 bg-white shadow-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
      >
        <AdImageWithFallback ad={currentAd} aspectClass="aspect-[3/1]" />
      </a>
    </section>
  );
};

interface TanzaniaShowcasePairProps {
  visible: boolean;
  language: LanguageCode;
  placement: string;
  className?: string;
}

export const TanzaniaShowcasePair: React.FC<TanzaniaShowcasePairProps> = ({
  visible,
  language,
  placement,
  className = '',
}) => {
  if (!visible) return null;
  const isSw = language === 'sw';

  return (
    <section
      aria-label={isSw ? 'Matangazo ya Classic Brand Tanzania' : 'Classic Brand Tanzania Services'}
      className={`w-full space-y-3 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span className="font-display text-sm sm:text-base font-bold text-white">
            Classic Brand Tanzania
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isSw ? 'Tangazo Rasmi (Tanzania Pekee)' : 'Official Partner · Tanzania'}
          </span>
        </div>

        <a
          href={buildClassicBrandWhatsAppUrl()}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackSponsorAdClick('classic-brand-header-whatsapp', placement)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#25D366] hover:text-[#3ee37d] transition-colors whitespace-nowrap"
        >
          <MessageCircle className="h-3.5 w-3.5" />
          <span>WhatsApp {CLASSIC_BRAND_DISPLAY_PHONE}</span>
        </a>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {TANZANIA_SHOWCASE_POSTERS.map((ad) => {
          const href = buildClassicBrandWhatsAppUrl(ad.whatsappPrefill);
          return (
            <a
              key={ad.id}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackSponsorAdClick(ad.id, placement)}
              aria-label={`${ad.title} — ${isSw ? 'Fungua WhatsApp' : 'Open WhatsApp'} ${CLASSIC_BRAND_DISPLAY_PHONE}`}
              className="group block overflow-hidden rounded-xl border border-white/12 hover:border-[#25D366]/65 bg-white shadow-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
            >
              <AdImageWithFallback ad={ad} aspectClass="aspect-[3/2]" />
            </a>
          );
        })}
      </div>
    </section>
  );
};

interface TanzaniaPlayerOverlayAdProps {
  visible: boolean;
  language: LanguageCode;
  placement: string;
  mediaTitle?: string;
  centered?: boolean;
  onClose: () => void;
  onTapAd?: () => void;
  className?: string;
}

export const TanzaniaPlayerOverlayAd: React.FC<TanzaniaPlayerOverlayAdProps> = ({
  visible,
  language,
  placement,
  mediaTitle,
  centered = false,
  onClose,
  onTapAd,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (!visible) return null;

  const isSw = language === 'sw';
  const ad = TANZANIA_PLAYER_OVERLAY_AD;
  const prefill = mediaTitle
    ? `Habari Classic Brand Tanzania, nimeona tangazo lenu nikitazama "${mediaTitle}" kwenye NeliPlay. Naomba maelezo ya huduma na bei zenu.`
    : ad.whatsappPrefill;
  const whatsappUrl = buildClassicBrandWhatsAppUrl(prefill);

  const hasPositionClass = /\b(absolute|fixed|sticky)\b/.test(className);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`pointer-events-auto ${hasPositionClass ? '' : 'relative'} overflow-hidden rounded-xl border border-white/25 bg-[#121218]/95 backdrop-blur-md ${
        centered
          ? 'w-[260px] min-[400px]:w-[310px] sm:w-[390px] md:w-[420px] max-w-[88vw] shadow-[0_24px_64px_rgba(0,0,0,0.92)]'
          : 'w-[210px] min-[420px]:w-[250px] sm:w-[290px] shadow-[0_16px_44px_rgba(0,0,0,0.85)]'
      } ${className}`}
    >
      {/* Prominent X Close Button */}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
        aria-label={isSw ? 'Funga tangazo' : 'Close ad'}
        title={isSw ? 'Funga tangazo' : 'Close ad'}
        className="absolute top-2 right-2 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/80 hover:bg-rose-600 text-white border border-white/25 shadow-lg transition-colors"
      >
        <X className="h-4 w-4" />
      </button>

      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          e.stopPropagation();
          trackSponsorAdClick(ad.id, placement);
          onTapAd?.();
        }}
        aria-label={`${ad.title} — ${isSw ? 'Gusa kuwasiliana WhatsApp' : 'Tap to message on WhatsApp'} ${CLASSIC_BRAND_DISPLAY_PHONE}`}
        className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
      >
        {!imgFailed ? (
          <div className="relative aspect-[3/2] w-full overflow-hidden bg-white">
            <img
              src={ad.imageUrl}
              alt={ad.alt}
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
            />
          </div>
        ) : (
          <div className="flex aspect-[3/2] w-full flex-col items-center justify-center bg-[#181822] px-4 text-center">
            <p className="font-display text-sm font-bold text-white">{ad.title}</p>
            <p className="mt-1 text-xs text-zinc-300">{CLASSIC_BRAND_DISPLAY_PHONE}</p>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 bg-[#0F1714] px-3 py-2 text-[11px] font-semibold text-white border-t border-white/10">
          <span className="inline-flex items-center gap-1.5 text-[#25D366] truncate">
            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {isSw ? 'Gusa kuwasiliana WhatsApp' : 'Tap for WhatsApp'}
            </span>
          </span>
          <span className="shrink-0 font-mono-tabular text-[10px] text-zinc-300">
            {CLASSIC_BRAND_DISPLAY_PHONE}
          </span>
        </div>
      </a>
    </div>
  );
};
