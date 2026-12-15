import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  QrCode,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { LanguageCode, MediaItem } from '../types/media';
import { PosterVisual } from './BrandMark';
import { getBestAppLaunchHref } from '../lib/deepLink';
import { trackShareTelemetry } from '../lib/analytics';

interface ShareTitleModalProps {
  item: MediaItem;
  language: LanguageCode;
  onClose: () => void;
}

export const ShareTitleModal: React.FC<ShareTitleModalProps> = ({
  item,
  language,
  onClose,
}) => {
  const isSw = language === 'sw';
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/watch/${encodeURIComponent(item.watchId)}?s=${encodeURIComponent(item.shareId)}`
      : `/watch/${item.watchId}`;

  const appDeepLink = getBestAppLaunchHref({
    kind: 'watch',
    token: item.watchId,
    shareId: item.shareId,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(shareUrl, {
      width: 280,
      margin: 2,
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
  }, [shareUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setCopied(true);
      trackShareTelemetry(item.id, 'copy', item.title);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard permissions error
    }
  };

  const handleNativeShare = async () => {
    if (!navigator.share) {
      await handleCopy();
      return;
    }
    try {
      await navigator.share({
        title: `${item.title} — NeliPlay`,
        text: isSw
          ? `Tazama "${item.title}" (${item.year}) kwenye NeliPlay:`
          : `Watch "${item.title}" (${item.year}) on NeliPlay:`,
        url: shareUrl,
      });
      trackShareTelemetry(item.id, 'native', item.title);
    } catch {
      // Cancelled by user
    }
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    `${isSw ? 'Tazama' : 'Watch'} "${item.title}" (${item.year}) ${
      isSw ? 'kwenye NeliPlay:' : 'on NeliPlay:'
    } ${shareUrl}`
  )}`;

  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-title-heading"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md rounded-xl border border-white/12 bg-[#111117] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <QrCode className="h-4.5 w-4.5 text-[#F41E83]" />
            <h2 id="share-title-heading" className="font-display text-base font-bold text-white">
              {isSw ? 'Shiriki Filamu kwa QR & Link' : 'Share Title & QR Code'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Title Preview */}
          <div className="flex items-center gap-3.5">
            <div className="w-14 aspect-[2/3] shrink-0 overflow-hidden rounded-md bg-[#181820] ring-1 ring-white/10">
              <PosterVisual item={item} variant="poster" priority />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm sm:text-base font-bold text-white line-clamp-1">
                {item.title}
              </p>
              <p className="mt-0.5 text-xs text-zinc-400 truncate">
                {item.year} · {item.genres[0]} · {item.country}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                {isSw
                  ? 'Scan QR kufungua moja kwa moja kwenye simu au App'
                  : 'Scan QR to open this title directly on phone or inside the App'}
              </p>
            </div>
          </div>

          {/* Scannable QR Code */}
          <div className="flex flex-col items-center rounded-lg border border-white/8 bg-[#0C0C11] p-4 space-y-3">
            <div className="flex h-44 w-44 items-center justify-center rounded-lg bg-white p-2 shadow-inner">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code for ${item.title}`}
                  className="h-full w-full object-contain"
                />
              ) : (
                <QrCode className="h-10 w-10 text-zinc-700" />
              )}
            </div>

            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download={`neliplay-${item.watchId}-qr.png`}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isSw ? 'Hifadhi Picha ya QR' : 'Save QR Image'}</span>
              </a>
            )}
          </div>

          {/* Copyable Direct Link */}
          <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#0B0B10] px-3 py-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Share URL"
              className="min-w-0 flex-1 bg-transparent text-xs font-mono-tabular text-zinc-300 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-white shrink-0 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{isSw ? 'Imenakiliwa' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>{isSw ? 'Nakili' : 'Copy'}</span>
                </>
              )}
            </button>
          </div>

          {/* Direct Social & App Actions */}
          <div className="grid grid-cols-3 gap-2">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackShareTelemetry(item.id, 'whatsapp', item.title)}
              className="flex items-center justify-center gap-1.5 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 px-3 py-2.5 text-xs font-semibold text-emerald-200 transition-colors"
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" />
              <span>WhatsApp</span>
            </a>

            <a
              href={facebookHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackShareTelemetry(item.id, 'facebook', item.title)}
              className="flex items-center justify-center gap-1.5 rounded-md bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/30 px-3 py-2.5 text-xs font-semibold text-sky-200 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>Facebook</span>
            </a>

            <button
              type="button"
              onClick={handleNativeShare}
              className="flex items-center justify-center gap-1.5 rounded-md bg-white/8 hover:bg-white/15 border border-white/10 px-3 py-2.5 text-xs font-semibold text-white transition-colors"
            >
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span>{isSw ? 'Zaidi' : 'More'}</span>
            </button>
          </div>

          <a
            href={appDeepLink}
            onClick={() => trackShareTelemetry(item.id, 'app', item.title)}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-xs font-medium text-zinc-200 transition-colors"
          >
            <Smartphone className="h-3.5 w-3.5 text-[#F41E83] shrink-0" />
            <span>
              {isSw ? 'Fungua kwenye NeliPlay App' : 'Open Directly in NeliPlay App'}
            </span>
          </a>
        </div>
      </div>
    </div>
  );
};
