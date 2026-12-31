import React, { useEffect, useState } from 'react';
import { CastMember, MediaItem } from '../types/media';
import { CelebrationThemeKey, sanitizeExternalAssetUrl } from '../lib/celebrations';
import { useCelebration } from '../lib/celebrationContext';

export const NELIPLAY_LOGO_ICON = '/assets/brand/logo-main.webp';
export const NELIPLAY_LOGO_BANNER = '/assets/brand/logo-og.jpg';
export const NELIPLAY_LOGO_WORD = '/assets/brand/logo-main.webp';

export const FESTIVE_LOGO_MAP: Partial<Record<CelebrationThemeKey, string>> = {
  christmas: '/assets/brand/festive-christmas.webp',
  new_year: '/assets/brand/festive-new-year.webp',
  tz_independence: '/assets/brand/festive-tz-independence.webp',
  eid_fitr: '/assets/brand/festive-eid.webp',
  eid_adha: '/assets/brand/festive-eid.webp',
  easter: '/assets/brand/festive-easter.webp',
  valentines: '/assets/brand/festive-valentines.webp',
  diwali: '/assets/brand/festive-diwali.webp',
};

const THEME_RING_STYLES: Record<CelebrationThemeKey, string> = {
  christmas: 'ring-2 ring-sky-200/80 shadow-[0_0_16px_rgba(225,29,72,0.55)]',
  new_year: 'ring-2 ring-amber-300/85 shadow-[0_0_18px_rgba(245,158,11,0.58)]',
  eid_fitr: 'ring-2 ring-emerald-400/85 shadow-[0_0_18px_rgba(16,185,129,0.55)]',
  eid_adha: 'ring-2 ring-teal-300/85 shadow-[0_0_18px_rgba(20,184,166,0.55)]',
  easter: 'ring-2 ring-purple-300/85 shadow-[0_0_16px_rgba(168,85,247,0.5)]',
  valentines: 'ring-2 ring-rose-400/85 shadow-[0_0_18px_rgba(244,30,131,0.55)]',
  tz_independence: 'ring-2 ring-[#FCD116]/90 shadow-[0_0_18px_rgba(30,181,58,0.55)]',
  tz_union: 'ring-2 ring-[#00A3DD]/90 shadow-[0_0_16px_rgba(252,209,22,0.5)]',
  ke_madaraka: 'ring-2 ring-[#BB0000]/90 shadow-[0_0_18px_rgba(0,102,0,0.55)]',
  ke_jamhuri: 'ring-2 ring-[#006600]/90 shadow-[0_0_18px_rgba(187,0,0,0.55)]',
  ug_independence: 'ring-2 ring-[#FCDC04]/90 shadow-[0_0_18px_rgba(217,0,0,0.5)]',
  diwali: 'ring-2 ring-amber-400/90 shadow-[0_0_18px_rgba(192,38,211,0.55)]',
  chinese_new_year: 'ring-2 ring-amber-400/90 shadow-[0_0_18px_rgba(220,38,38,0.55)]',
  thanksgiving: 'ring-2 ring-orange-400/90 shadow-[0_0_16px_rgba(245,158,11,0.5)]',
  africa_day: 'ring-2 ring-emerald-400/85 shadow-[0_0_16px_rgba(245,158,11,0.5)]',
  national_day: 'ring-2 ring-amber-300/80 shadow-[0_0_16px_rgba(59,130,246,0.45)]',
  appreciation: 'ring-2 ring-fuchsia-300/85 shadow-[0_0_18px_rgba(244,30,131,0.5)]',
};

const SeasonalLogoOverlay: React.FC<{ theme: CelebrationThemeKey }> = ({ theme }) => {
  switch (theme) {
    case 'christmas':
      return (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-white/60 bg-gradient-to-b from-sky-300/20 via-transparent to-red-600/20"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 40 40"
            className="pointer-events-none absolute -top-[28%] -right-[22%] h-[68%] w-[68%] drop-shadow-md"
          >
            <path d="M7 24 C10 10, 24 6, 33 13 C27 14, 24 19, 25 24 Z" fill="#DC2626" />
            <ellipse cx="16" cy="24" rx="11" ry="3.5" fill="#F8FAFC" />
            <circle cx="33.5" cy="13.5" r="3.2" fill="#F8FAFC" />
          </svg>
        </>
      );
    case 'new_year':
      return (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-tr from-amber-500/25 via-transparent to-yellow-200/30"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 40 40"
            className="pointer-events-none absolute -top-[26%] left-[12%] h-[50%] w-[76%] drop-shadow"
          >
            <path d="M6 26 L9 12 L16 19 L20 9 L24 19 L31 12 L34 26 Z" fill="#FBBF24" stroke="#FEF08A" strokeWidth="1.2" />
            <rect x="6" y="25" width="28" height="3.5" rx="1.5" fill="#D97706" />
          </svg>
        </>
      );
    case 'eid_fitr':
    case 'eid_adha':
      return (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-t from-emerald-600/35 via-transparent to-amber-300/20"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 40 40"
            className="pointer-events-none absolute -top-[18%] -left-[14%] h-[54%] w-[54%] drop-shadow"
          >
            <path d="M22 6 A11 11 0 1 0 32 22 A8.5 8.5 0 1 1 22 6 Z" fill="#FDE047" />
            <circle cx="29" cy="11" r="1.8" fill="#FEF9C3" />
          </svg>
        </>
      );
    case 'valentines':
      return (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-t from-rose-600/30 via-transparent to-pink-400/20"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="pointer-events-none absolute -top-[16%] -right-[14%] h-[46%] w-[46%] drop-shadow"
          >
            <path
              d="M12 21s-7-4.4-9.2-8.4C1.2 9.4 3.2 6 6.8 6c2 0 3.5 1.1 5.2 2.9C13.7 7.1 15.2 6 17.2 6c3.6 0 5.6 3.4 4 6.6C19 16.6 12 21 12 21z"
              fill="#F41E83"
              stroke="#FECDD3"
              strokeWidth="1.2"
            />
          </svg>
        </>
      );
    case 'easter':
      return (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-b from-purple-400/25 via-transparent to-emerald-400/25"
        />
      );
    case 'tz_independence':
    case 'tz_union':
      return (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[16%] bg-[linear-gradient(90deg,#1EB53A_0%,#1EB53A_30%,#FCD116_30%,#FCD116_42%,#09090D_42%,#09090D_58%,#FCD116_58%,#FCD116_70%,#00A3DD_70%,#00A3DD_100%)]"
        />
      );
    case 'ke_madaraka':
    case 'ke_jamhuri':
      return (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[16%] bg-[linear-gradient(90deg,#111111_0%,#111111_28%,#FFFFFF_28%,#FFFFFF_33%,#BB0000_33%,#BB0000_67%,#FFFFFF_67%,#FFFFFF_72%,#006600_72%,#006600_100%)]"
        />
      );
    case 'ug_independence':
      return (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[16%] bg-[linear-gradient(90deg,#111111_0%,#111111_33%,#FCDC04_33%,#FCDC04_66%,#D90000_66%,#D90000_100%)]"
        />
      );
    case 'diwali':
    case 'chinese_new_year':
    case 'thanksgiving':
    case 'africa_day':
    case 'national_day':
    case 'appreciation':
      return (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-tr from-[color:var(--neli-celebration-accent,#F41E83)]/25 via-transparent to-[color:var(--neli-celebration-secondary,#F59E0B)]/25"
        />
      );
    default:
      return null;
  }
};

export const NeliLogoMark: React.FC<{
  size?: number;
  className?: string;
  theme?: CelebrationThemeKey | null;
  customLogoUrl?: string | null;
  disableSeasonal?: boolean;
}> = ({ size = 32, className = '', theme, customLogoUrl, disableSeasonal = false }) => {
  const { activeCelebration, festiveEnabled } = useCelebration();
  const [customImgError, setCustomImgError] = useState(false);

  const effectiveTheme: CelebrationThemeKey | null = disableSeasonal
    ? null
    : theme !== undefined
    ? theme
    : festiveEnabled && activeCelebration
    ? activeCelebration.theme
    : null;

  const candidateCustom = disableSeasonal
    ? undefined
    : sanitizeExternalAssetUrl(customLogoUrl !== undefined ? customLogoUrl : activeCelebration?.customLogoUrl);

  useEffect(() => {
    setCustomImgError(false);
  }, [candidateCustom]);

  const useCustom = Boolean(candidateCustom && !customImgError);
  const festiveArtSrc = effectiveTheme && !useCustom ? FESTIVE_LOGO_MAP[effectiveTheme] : undefined;
  const useFestiveArt = Boolean(festiveArtSrc);
  const resolvedSrc = useCustom ? candidateCustom : festiveArtSrc || NELIPLAY_LOGO_ICON;
  const ringClass = effectiveTheme
    ? THEME_RING_STYLES[effectiveTheme]
    : useCustom
    ? 'ring-1 ring-white/15'
    : '';

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative rounded-lg shrink-0 ${className}`}
    >
      <div
        className={`relative h-full w-full overflow-hidden rounded-[inherit] ${
          useFestiveArt ? 'bg-[#0A0A0F]' : 'bg-transparent'
        } ${ringClass}`}
      >
        <img
          src={resolvedSrc}
          alt="NeliPlay"
          width={size}
          height={size}
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => {
            if (useCustom) setCustomImgError(true);
          }}
          className={`h-full w-full ${useFestiveArt || useCustom ? 'object-cover' : 'object-contain'}`}
        />
      </div>
      {effectiveTheme && !useCustom && !useFestiveArt && <SeasonalLogoOverlay theme={effectiveTheme} />}
    </div>
  );
};

export const NeliBrandWordmark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`font-display font-extrabold tracking-tight text-white ${className}`}>
    Neli<span className="text-[#F41E83]">Play</span>
  </span>
);

export const PosterVisual: React.FC<{
  item: MediaItem;
  variant?: 'poster' | 'backdrop';
  priority?: boolean;
  className?: string;
}> = ({ item, variant = 'poster', priority = false, className = '' }) => {
  const [imgError, setImgError] = useState(false);
  const src =
    variant === 'backdrop'
      ? item.backdropImage || item.image
      : item.image || item.backdropImage;

  useEffect(() => {
    setImgError(false);
  }, [src]);

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={item.title}
        draggable={false}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`h-full w-full object-cover object-top ${className}`}
      />
    );
  }

  return (
    <div
      className={`flex h-full w-full items-end bg-[#18181D] p-4 ${className}`}
      role="img"
      aria-label={item.title}
    >
      <div>
        <p className="font-display text-sm font-semibold text-white">{item.title}</p>
        <p className="text-xs text-zinc-400">
          {item.year} · {item.genres[0]}
        </p>
      </div>
    </div>
  );
};

export const CastCredit: React.FC<{ member: CastMember; role: string }> = ({ member, role }) => {
  const [imgError, setImgError] = useState(false);
  useEffect(() => {
    setImgError(false);
  }, [member.profileImage]);
  const initials = member.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex items-center gap-3 rounded-lg bg-[#16161B] px-3.5 py-2.5">
      {member.profileImage && !imgError ? (
        <img
          src={member.profileImage}
          alt={member.name}
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-11 w-11 shrink-0 rounded-full object-cover object-top bg-zinc-800"
        />
      ) : (
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-zinc-200 font-display">
          {initials}
        </div>
      )}
      <div className="min-w-0">
        <p className="text-sm font-medium text-white truncate">{member.name}</p>
        <p className="text-xs text-zinc-400 truncate">{role}</p>
      </div>
    </div>
  );
};
