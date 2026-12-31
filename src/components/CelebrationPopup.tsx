import React, { useEffect, useState } from 'react';
import { Heart, Sparkles, Star, X } from 'lucide-react';
import { CelebrationThemeKey, sanitizeExternalAssetUrl } from '../lib/celebrations';
import { useCelebration } from '../lib/celebrationContext';
import { NeliBrandWordmark, NeliLogoMark } from './BrandMark';

type PopupTheme = CelebrationThemeKey | 'welcome';

const THEME_GRADIENTS: Record<PopupTheme, string> = {
  welcome: 'from-[#1f0a1d] via-[#11101d] to-[#0a0f1f]',
  christmas: 'from-[#0d2137] via-[#111827] to-[#2d0c16]',
  new_year: 'from-[#1b1407] via-[#140e1c] to-[#0b0c18]',
  eid_fitr: 'from-[#05241c] via-[#0c1a1b] to-[#1a1807]',
  eid_adha: 'from-[#062425] via-[#0b1820] to-[#1c1607]',
  easter: 'from-[#221235] via-[#15182d] to-[#10261e]',
  valentines: 'from-[#33081a] via-[#1c0916] to-[#110814]',
  tz_independence: 'from-[#062a16] via-[#0b1926] to-[#0a2333]',
  tz_union: 'from-[#062233] via-[#0b1824] to-[#1f1b07]',
  ke_madaraka: 'from-[#2a0909] via-[#131315] to-[#072412]',
  ke_jamhuri: 'from-[#072412] via-[#131315] to-[#2a0909]',
  ug_independence: 'from-[#19160a] via-[#1e1209] to-[#260909]',
  diwali: 'from-[#2a1206] via-[#1f0b29] to-[#12081c]',
  chinese_new_year: 'from-[#330a0a] via-[#240b0e] to-[#1f1407]',
  thanksgiving: 'from-[#2e1505] via-[#1e120a] to-[#140e09]',
  africa_day: 'from-[#082414] via-[#1e1a07] to-[#290b0b]',
  national_day: 'from-[#0b1a33] via-[#121324] to-[#211216]',
  appreciation: 'from-[#220a2e] via-[#130e24] to-[#240a1d]',
};

/** Decorative bespoke SVG artwork layered delicately behind each festive greeting card */
const ThemeBackdropArtwork: React.FC<{ theme: PopupTheme; accent: string; secondary: string }> = ({
  theme,
  accent,
  secondary,
}) => {
  switch (theme) {
    case 'christmas':
      return (
        <svg aria-hidden="true" viewBox="0 0 420 260" className="pointer-events-none absolute inset-0 h-full w-full opacity-55">
          {/* Pine tree silhouette on right */}
          <polygon points="365,55 322,135 408,135" fill="#14532D" opacity="0.65" />
          <polygon points="365,98 312,188 418,188" fill="#166534" opacity="0.7" />
          <polygon points="365,142 300,235 430,235" fill="#14532D" opacity="0.8" />
          <circle cx="365" cy="52" r="6" fill="#FDE047" />
          {/* Snowflakes & baubles */}
          <circle cx="352" cy="118" r="3.5" fill="#F43F5E" />
          <circle cx="380" cy="148" r="3.5" fill="#FBBF24" />
          <circle cx="342" cy="176" r="4" fill="#38BDF8" />
          <circle cx="390" cy="198" r="4" fill="#F43F5E" />
          <circle cx="52" cy="48" r="2.2" fill="#E0F2FE" />
          <circle cx="105" cy="28" r="1.8" fill="#FFFFFF" />
          <circle cx="290" cy="42" r="2.4" fill="#BAE6FD" />
          <circle cx="72" cy="160" r="2" fill="#E0F2FE" />
          {/* Gift boxes left */}
          <rect x="26" y="198" width="44" height="36" rx="4" fill="#BE123C" opacity="0.75" />
          <rect x="44" y="198" width="8" height="36" fill="#FDE047" opacity="0.85" />
          <rect x="26" y="212" width="44" height="6" fill="#FDE047" opacity="0.85" />
          <path d="M0,236 Q110,218 220,234 T420,228 L420,260 L0,260 Z" fill="#E0F2FE" opacity="0.16" />
        </svg>
      );
    case 'new_year':
      return (
        <svg aria-hidden="true" viewBox="0 0 420 260" className="pointer-events-none absolute inset-0 h-full w-full opacity-60">
          {[
            { cx: 74, cy: 62, r: 42, c: '#FDE047' },
            { cx: 348, cy: 68, r: 48, c: '#F59E0B' },
            { cx: 215, cy: 36, r: 28, c: '#F472B6' },
          ].map((fw, idx) => (
            <g key={idx} transform={`translate(${fw.cx} ${fw.cy})`}>
              {Array.from({ length: 12 }).map((_, i) => {
                const ang = (i * Math.PI) / 6;
                return (
                  <line
                    key={i}
                    x1={Math.cos(ang) * 8}
                    y1={Math.sin(ang) * 8}
                    x2={Math.cos(ang) * fw.r}
                    y2={Math.sin(ang) * fw.r}
                    stroke={fw.c}
                    strokeWidth="2"
                    strokeLinecap="round"
                    opacity="0.7"
                  />
                );
              })}
              <circle cx="0" cy="0" r="4" fill="#FFFFFF" opacity="0.8" />
            </g>
          ))}
        </svg>
      );
    case 'eid_fitr':
    case 'eid_adha':
      return (
        <svg aria-hidden="true" viewBox="0 0 420 260" className="pointer-events-none absolute inset-0 h-full w-full opacity-60">
          {/* Crescent moon */}
          <path d="M84 32 A34 34 0 1 0 116 84 A26 26 0 1 1 84 32 Z" fill="#FDE047" opacity="0.85" />
          {/* Hanging lanterns right */}
          <line x1="350" y1="0" x2="350" y2="54" stroke="#FBBF24" strokeWidth="1.5" />
          <path d="M336 62 L350 50 L364 62 L360 92 L340 92 Z" fill="#F59E0B" opacity="0.75" />
          <rect x="343" y="64" width="14" height="20" rx="3" fill="#FEF08A" opacity="0.85" />
          <line x1="386" y1="0" x2="386" y2="80" stroke="#FBBF24" strokeWidth="1.5" />
          <path d="M375 86 L386 76 L397 86 L394 110 L378 110 Z" fill="#10B981" opacity="0.8" />
          <rect x="381" y="88" width="10" height="16" rx="2" fill="#FEF08A" opacity="0.8" />
          {/* Distant mosque domes silhouette */}
          <path d="M0 240 L0 218 L48 218 Q72 184 96 218 L145 218 L145 190 L152 178 L159 190 L159 218 L240 218 Q272 174 304 218 L420 218 L420 260 L0 260 Z" fill="#064E3B" opacity="0.6" />
        </svg>
      );
    case 'valentines':
      return (
        <svg aria-hidden="true" viewBox="0 0 420 260" className="pointer-events-none absolute inset-0 h-full w-full opacity-50">
          {[
            { x: 52, y: 66, s: 1.35, c: '#E11D48' },
            { x: 358, y: 58, s: 1.5, c: '#F41E83' },
            { x: 332, y: 185, s: 1.15, c: '#FB7185' },
            { x: 74, y: 192, s: 1.0, c: '#F41E83' },
          ].map((h, i) => (
            <path
              key={i}
              transform={`translate(${h.x} ${h.y}) scale(${h.s})`}
              d="M0 10 C-18 -4 -14 -22 0 -10 C14 -22 18 -4 0 10 Z"
              fill={h.c}
              opacity="0.65"
            />
          ))}
        </svg>
      );
    case 'easter':
      return (
        <svg aria-hidden="true" viewBox="0 0 420 260" className="pointer-events-none absolute inset-0 h-full w-full opacity-50">
          <ellipse cx="210" cy="245" rx="220" ry="62" fill="#FBBF24" opacity="0.16" />
          <g fill="#FEF9C3" opacity="0.35">
            <rect x="52" y="130" width="12" height="90" rx="3" />
            <rect x="30" y="152" width="56" height="12" rx="3" />
          </g>
          <ellipse cx="360" cy="212" rx="18" ry="24" fill="#A855F7" opacity="0.6" />
          <ellipse cx="386" cy="218" rx="14" ry="19" fill="#10B981" opacity="0.6" />
          <ellipse cx="332" cy="219" rx="14" ry="19" fill="#F472B6" opacity="0.6" />
        </svg>
      );
    case 'tz_independence':
    case 'tz_union':
      return (
        <svg aria-hidden="true" viewBox="0 0 420 260" className="pointer-events-none absolute inset-0 h-full w-full opacity-55">
          <path d="M-20 0 L150 0 L-20 135 Z" fill="#1EB53A" opacity="0.55" />
          <path d="M150 0 L185 0 L-20 165 L-20 135 Z" fill="#FCD116" opacity="0.65" />
          <path d="M440 260 L265 260 L440 120 Z" fill="#00A3DD" opacity="0.5" />
          <path d="M265 260 L235 260 L440 96 L440 120 Z" fill="#FCD116" opacity="0.55" />
        </svg>
      );
    case 'ke_madaraka':
    case 'ke_jamhuri':
      return (
        <svg aria-hidden="true" viewBox="0 0 420 260" className="pointer-events-none absolute inset-0 h-full w-full opacity-45">
          <rect x="0" y="0" width="420" height="14" fill="#111111" />
          <rect x="0" y="14" width="420" height="3" fill="#FFFFFF" />
          <rect x="0" y="17" width="420" height="12" fill="#BB0000" />
          <rect x="0" y="29" width="420" height="3" fill="#FFFFFF" />
          <rect x="0" y="32" width="420" height="12" fill="#006600" />
          <path d="M-20 260 L440 175 L440 260 Z" fill="#006600" opacity="0.35" />
        </svg>
      );
    case 'ug_independence':
      return (
        <svg aria-hidden="true" viewBox="0 0 420 260" className="pointer-events-none absolute inset-0 h-full w-full opacity-45">
          <rect x="0" y="0" width="420" height="10" fill="#111111" />
          <rect x="0" y="10" width="420" height="10" fill="#FCDC04" />
          <rect x="0" y="20" width="420" height="10" fill="#D90000" />
          <path d="M0 240 L420 180 L420 260 L0 260 Z" fill="#FCDC04" opacity="0.18" />
        </svg>
      );
    default:
      return (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(circle at 18% 18%, ${accent}38 0%, transparent 48%), radial-gradient(circle at 82% 80%, ${secondary}2E 0%, transparent 50%)`,
          }}
        />
      );
  }
};

export const CelebrationPopup: React.FC = () => {
  const { activePopup, dismissPopup, disableFestiveFromPopup, reducedMotion } = useCelebration();
  const [visible, setVisible] = useState(false);
  const [bgError, setBgError] = useState(false);

  const customBg = sanitizeExternalAssetUrl(activePopup?.celebration?.customBackgroundUrl);

  useEffect(() => {
    setBgError(false);
  }, [customBg]);

  useEffect(() => {
    if (!activePopup) {
      setVisible(false);
      return;
    }
    const raf = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(raf);
  }, [activePopup]);

  useEffect(() => {
    if (!activePopup) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissPopup();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePopup, dismissPopup]);

  if (!activePopup) return null;

  const isHoliday = activePopup.kind === 'holiday_greeting';
  const gradient = THEME_GRADIENTS[activePopup.theme] || THEME_GRADIENTS.welcome;
  const accent = activePopup.accentColor || '#F41E83';
  const secondary = activePopup.secondaryColor || '#F59E0B';

  const CtaIcon =
    activePopup.theme === 'valentines' || activePopup.kind === 'first_time_visitor'
      ? Heart
      : activePopup.theme === 'new_year' || activePopup.theme === 'appreciation'
      ? Star
      : Sparkles;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="neliplay-celebration-title"
      className={`fixed inset-0 z-[85] flex items-center justify-center p-4 sm:p-6 bg-black/75 backdrop-blur-sm transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismissPopup();
      }}
    >
      <div
        className={`relative w-full max-w-[440px] overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-br ${gradient} shadow-[0_24px_80px_rgba(0,0,0,0.8)] ${
          reducedMotion
            ? ''
            : `transition-all duration-300 ease-out ${
                visible ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 translate-y-3'
              }`
        }`}
        style={{
          boxShadow: `0 24px 80px rgba(0,0,0,0.82), 0 0 42px ${accent}33`,
        }}
      >
        {/* Optional Admin Custom Background with Safe Scrim */}
        {customBg && !bgError && (
          <>
            <img
              src={customBg}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setBgError(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/60 via-black/70 to-black/90"
            />
          </>
        )}

        {/* Bespoke Theme Artwork */}
        <ThemeBackdropArtwork theme={activePopup.theme} accent={accent} secondary={secondary} />

        {/* Visible Accessible 44×44px Close Button */}
        <button
          type="button"
          onClick={() => dismissPopup()}
          aria-label="Close greeting"
          className="absolute right-2.5 top-2.5 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80 ring-1 ring-white/20 transition-colors"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Card Content */}
        <div className="relative z-10 flex flex-col items-center px-6 pt-8 pb-6 sm:px-8 sm:pt-9 sm:pb-7 text-center">
          {/* Official NeliPlay Logo with Seasonal Framing */}
          <div className="flex flex-col items-center">
            <NeliLogoMark
              size={activePopup.theme === 'welcome' ? 76 : 88}
              theme={activePopup.theme === 'welcome' ? null : activePopup.theme}
              customLogoUrl={activePopup.celebration?.customLogoUrl}
              disableSeasonal={activePopup.theme === 'welcome'}
              className="rounded-2xl shadow-2xl"
            />
            <div className="mt-2.5 flex items-center gap-2">
              <NeliBrandWordmark className="text-lg sm:text-xl font-extrabold" />
            </div>
          </div>

          {activePopup.isSimulated && (
            <span className="mt-2 rounded bg-amber-400/20 border border-amber-300/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-200">
              Preview Mode
            </span>
          )}

          {/* Personalized Greeting Title */}
          <h2
            id="neliplay-celebration-title"
            className="mt-5 font-display text-2xl sm:text-[27px] font-extrabold leading-tight tracking-tight text-white drop-shadow"
          >
            {activePopup.title}
          </h2>

          {/* Message Body */}
          <p className="mt-3 max-w-[34ch] text-sm leading-relaxed text-zinc-100/90">
            {activePopup.message}
          </p>

          {/* Accent Divider */}
          <div
            className="my-4 flex items-center gap-2.5 w-full max-w-[200px]"
            aria-hidden="true"
          >
            <div className="h-px flex-1 bg-white/20" />
            <Star className="h-3.5 w-3.5 shrink-0" style={{ color: secondary }} />
            <div className="h-px flex-1 bg-white/20" />
          </div>

          {/* Brand Tagline */}
          <p className="text-xs font-semibold tracking-wide" style={{ color: secondary }}>
            {activePopup.tagline}
          </p>

          {/* Primary Action Button */}
          <button
            type="button"
            onClick={() => dismissPopup()}
            className="mt-5 inline-flex min-h-[46px] min-w-[180px] items-center justify-center gap-2 rounded-xl px-6 py-2.5 font-display text-sm font-bold text-white shadow-lg transition-transform hover:scale-[1.02] active:scale-[0.98]"
            style={{
              background: `linear-gradient(135deg, ${accent} 0%, ${secondary} 140%)`,
              boxShadow: `0 8px 28px ${accent}55`,
            }}
          >
            <CtaIcon className="h-4 w-4 shrink-0" />
            <span>{activePopup.ctaLabel}</span>
          </button>

          {/* Subtle Accessibility / Opt-Out Control for Holiday Themes */}
          {isHoliday && !activePopup.isSimulated && (
            <button
              type="button"
              onClick={disableFestiveFromPopup}
              className="mt-3 text-[11px] text-zinc-400 hover:text-zinc-200 underline-offset-2 hover:underline transition-colors"
            >
              Disable festive themes &amp; animations
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
