import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Code2,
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
import { isSingleMovie } from '../lib/appOnly';
import { trackShareTelemetry } from '../lib/analytics';

interface ShareTitleModalProps {
  item: MediaItem;
  language: LanguageCode;
  initialTab?: 'share' | 'embed';
  onClose: () => void;
}

export const ShareTitleModal: React.FC<ShareTitleModalProps> = ({
  item,
  language,
  initialTab = 'share',
  onClose,
}) => {
  const isSw = language === 'sw';
  const canEmbed = isSingleMovie(item);
  const [activeTab, setActiveTab] = useState<'share' | 'embed'>(
    canEmbed && initialTab === 'embed' ? 'embed' : 'share'
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [embedAspect, setEmbedAspect] = useState<'16:9' | '9:16'>(
    item.videoAspectRatio === '9:16' ? '9:16' : '16:9'
  );
  const [embedThumbType, setEmbedThumbType] = useState<'16:9' | '9:16'>('9:16');

  useEffect(() => {
    setActiveTab(canEmbed && initialTab === 'embed' ? 'embed' : 'share');
  }, [canEmbed, initialTab]);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://neliplay.ai.studio';

  const shareUrl = `${origin}/watch/${encodeURIComponent(item.watchId)}?s=${encodeURIComponent(item.shareId)}`;
  const embedThumbParam = embedThumbType === '16:9' ? '16x9' : '9x16';
  const embedSrcUrl = `${origin}/embed/${encodeURIComponent(item.watchId)}?thumb=${embedThumbParam}&autoplay=1`;

  const embedThumbUrl = useMemo(() => {
    const rawThumb =
      embedThumbType === '16:9'
        ? item.backdropImage || item.image
        : item.image || item.backdropImage;
    if (!rawThumb) return `${origin}/pwa-512x512.png`;
    return rawThumb.startsWith('http') ? rawThumb : `${origin}${rawThumb.startsWith('/') ? '' : '/'}${rawThumb}`;
  }, [embedThumbType, item.backdropImage, item.image, origin]);

  const embedHtmlSnippet = useMemo(() => {
    const cleanTitle = `${item.title} (${item.year})`.replace(/"/g, '&quot;');
    const paddingBottom = embedAspect === '9:16' ? '177.78%' : '56.25%';
    const maxW = embedAspect === '9:16' ? '420px' : '100%';
    const posterFit = embedThumbType === embedAspect ? 'cover' : 'contain';
    return `<!-- NeliPlay Responsive Ad-Free Embedded Player -->\n<div itemscope itemtype="https://schema.org/VideoObject" style="position:relative;display:block;width:100%;max-width:${maxW};min-width:0;margin:0 auto;padding:0;padding-bottom:${paddingBottom};height:0;background:#000;overflow:hidden;border-radius:10px;box-sizing:border-box;">\n  <meta itemprop="name" content="${cleanTitle}" />\n  <meta itemprop="thumbnailUrl" content="${embedThumbUrl}" />\n  <meta itemprop="embedUrl" content="${embedSrcUrl}" />\n  <img\n    src="${embedThumbUrl}"\n    alt="${cleanTitle}"\n    itemprop="thumbnail"\n    style="position:absolute;top:0;left:0;right:0;bottom:0;width:100%;height:100%;object-fit:${posterFit};background:#000;display:block;margin:0 auto;"\n  />\n  <span aria-hidden="true" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(circle at center,rgba(0,0,0,0.18) 0%,rgba(0,0,0,0.52) 100%);pointer-events:none;"></span>\n  <span aria-hidden="true" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:9999px;background:rgba(244,30,131,0.94);box-shadow:0 12px 32px rgba(0,0,0,0.65),0 0 0 4px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;pointer-events:none;">\n    <svg width="24" height="24" viewBox="0 0 24 24" fill="#FFFFFF" style="margin-left:3px;" aria-hidden="true"><polygon points="6,4 20,12 6,20"></polygon></svg>\n  </span>\n  <iframe\n    src="${embedSrcUrl}"\n    title="${cleanTitle}"\n    style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;width:100% !important;height:100% !important;max-width:100% !important;min-width:0;border:0;margin:0;padding:0;display:block;"\n    allow="autoplay; fullscreen; encrypted-media; picture-in-picture"\n    referrerpolicy="strict-origin-when-cross-origin"\n    allowfullscreen\n    loading="lazy"\n  ></iframe>\n</div>`;
  }, [embedAspect, embedSrcUrl, embedThumbType, embedThumbUrl, item.title, item.year]);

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

  const handleCopyEmbed = async () => {
    try {
      await navigator.clipboard?.writeText(embedHtmlSnippet);
      setCopiedEmbed(true);
      trackShareTelemetry(item.id, 'embed', item.title);
      window.setTimeout(() => setCopiedEmbed(false), 2200);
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
        className="relative w-full max-w-lg rounded-xl border border-white/12 bg-[#111117] shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5">
            {activeTab === 'embed' ? (
              <Code2 className="h-4.5 w-4.5 text-[#FF7A1A]" />
            ) : (
              <QrCode className="h-4.5 w-4.5 text-[#F41E83]" />
            )}
            <h2 id="share-title-heading" className="font-display text-base font-bold text-white">
              {activeTab === 'embed'
                ? isSw
                  ? 'Weka Player Kwenye Tovuti Nyingine'
                  : 'Embed NeliPlay Player'
                : isSw
                ? 'Shiriki Filamu kwa QR & Link'
                : 'Share Title & QR Code'}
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

        {/* Mode Switch Tabs */}
        {canEmbed ? (
          <div className="grid grid-cols-2 border-b border-white/8 bg-[#0C0C12] p-1.5 gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('share')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                activeTab === 'share'
                  ? 'bg-[#F41E83] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{isSw ? 'Shiriki Link & QR' : 'Share Link & QR'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('embed')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                activeTab === 'embed'
                  ? 'bg-[#F41E83] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>{isSw ? 'Embed Player (Iframe)' : 'Embed Player'}</span>
            </button>
          </div>
        ) : (
          <div className="border-b border-white/8 bg-[#0C0C12] px-5 py-2 text-[11px] text-zinc-400 shrink-0">
            {isSw
              ? 'Embed player inapatikana kwa filamu moja tu (single movies), si series au short drama.'
              : 'Embed player is available for single movies only, not series or short dramas.'}
          </div>
        )}

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Title Preview */}
          <div className="flex items-center gap-3.5">
            <div className="w-14 aspect-[2/3] shrink-0 overflow-hidden rounded-md bg-[#181820] ring-1 ring-white/10">
              <PosterVisual item={item} variant="poster" priority />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm sm:text-base font-bold text-white line-clamp-1 select-text cursor-text">
                {item.title}
              </p>
              <p className="mt-0.5 text-xs text-zinc-400 truncate">
                {item.year} · {item.genres[0]} · {item.country} · ID: {item.watchId}
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                {activeTab === 'embed'
                  ? isSw
                    ? 'Player safi bila matangazo au metadata — video hutumia backdrop kama thumbnail'
                    : 'Clean ad-free player with no metadata overlay — video always uses backdrop thumbnail'
                  : isSw
                  ? 'Scan QR kufungua moja kwa moja kwenye simu au App'
                  : 'Scan QR to open this title directly on phone or inside the App'}
              </p>
            </div>
          </div>

          {activeTab === 'share' ? (
            <>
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
            </>
          ) : (
            <div className="space-y-4">
              {/* Embed Configuration Controls */}
              <div className="rounded-lg border border-white/8 bg-[#0C0C12] p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-zinc-400 mr-1">
                      {isSw ? 'Ukubwa:' : 'Player:'}
                    </span>
                    {(['16:9', '9:16'] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setEmbedAspect(ratio)}
                        className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          embedAspect === ratio
                            ? 'bg-[#F41E83] text-white'
                            : 'bg-white/5 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-zinc-400 mr-1">
                      {isSw ? 'Thumbnail:' : 'Thumbnail:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEmbedThumbType('16:9')}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        embedThumbType === '16:9'
                          ? 'bg-[#F41E83] text-white'
                          : 'bg-white/5 text-zinc-400 hover:text-white'
                      }`}
                    >
                      16:9
                    </button>
                    <button
                      type="button"
                      onClick={() => setEmbedThumbType('9:16')}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        embedThumbType === '9:16'
                          ? 'bg-[#F41E83] text-white'
                          : 'bg-white/5 text-zinc-400 hover:text-white'
                      }`}
                    >
                      9:16
                    </button>
                  </div>
                </div>

                {/* Live Cover Thumbnail Preview */}
                <div className="flex items-center gap-3 pt-1">
                  <div
                    className={`relative shrink-0 overflow-hidden rounded-md bg-black ring-1 ring-white/15 ${
                      embedThumbType === '9:16' ? 'w-14 aspect-[9/16]' : 'w-28 aspect-video'
                    }`}
                  >
                    <img
                      src={embedThumbUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    {embedThumbType === '16:9'
                      ? isSw
                        ? 'Thumbnail ya nje: Backdrop (16:9). Ndani ya video hutumia backdrop pia.'
                        : 'Cover thumbnail: 16:9 Backdrop. Inside the video player, backdrop is always used.'
                      : isSw
                      ? 'Thumbnail ya nje: Poster (9:16). Ndani ya video hutumia backdrop.'
                      : 'Cover thumbnail: 9:16 Poster (ideal for Blogger). Inside the video player, backdrop is always used.'}
                  </p>
                </div>
              </div>

              {/* Embed Code Textarea */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-300">
                    {isSw ? 'Kodi ya HTML (Iframe)' : 'Responsive HTML Iframe Code'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyEmbed}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#F41E83] hover:bg-[#e01977] px-3 py-1.5 text-xs font-bold text-white transition-colors"
                  >
                    {copiedEmbed ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>{isSw ? 'Imenakiliwa' : 'Copied Embed'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>{isSw ? 'Nakili Kodi' : 'Copy Code'}</span>
                      </>
                    )}
                  </button>
                </div>

                <textarea
                  readOnly
                  value={embedHtmlSnippet}
                  onFocus={(e) => e.currentTarget.select()}
                  rows={8}
                  aria-label="Embed HTML code"
                  className="w-full rounded-lg border border-white/12 bg-[#09090D] p-3 text-[11px] font-mono-tabular text-zinc-200 focus:border-[#F41E83] focus:outline-none select-text"
                />
              </div>

              {/* Preview Link */}
              <div className="flex items-center justify-end text-[11px] text-zinc-400">
                <a
                  href={embedSrcUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#F41E83] hover:text-white transition-colors"
                >
                  <span>{isSw ? 'Hakiki Embed Player' : 'Open Embed Preview'}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
