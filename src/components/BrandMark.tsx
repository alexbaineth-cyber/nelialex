import React, { useEffect, useState } from 'react';
import { CastMember, MediaItem } from '../types/media';

export const NELIPLAY_LOGO_ICON = '/assets/aistudio/channels4_profile_b4acac4b.jpg';
export const NELIPLAY_LOGO_BANNER = '/assets/aistudio/238be2bf-f63f-41b4-a382-befa1d4309ba_1850ae2d.jpg';
export const NELIPLAY_LOGO_WORD = '/assets/aistudio/bda27b22-712b-4373-8edd-ecf3617d9ffe_21fbe0a3.png';

export const NeliLogoMark: React.FC<{ size?: number; className?: string }> = ({
  size = 32,
  className = '',
}) => {
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative overflow-hidden rounded-lg bg-white ring-1 ring-white/15 shrink-0 ${className}`}
    >
      <img
        src={NELIPLAY_LOGO_ICON}
        alt="NeliPlay"
        draggable={false}
        className="h-full w-full object-cover scale-110"
      />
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
