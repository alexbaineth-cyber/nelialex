import React, { useEffect, useRef, useState } from 'react';
import { Eye, Sparkles, X } from 'lucide-react';
import { CelebrationThemeKey, COUNTRY_LOOKUP, formatGreetingText, sanitizeExternalAssetUrl } from '../lib/celebrations';
import { useCelebration } from '../lib/celebrationContext';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  color: string;
  rotation: number;
  vRot: number;
  shape: 'circle' | 'heart' | 'rect' | 'diamond' | 'spark';
}

function getParticleSpec(theme: CelebrationThemeKey): {
  colors: string[];
  shapes: Particle['shape'][];
  count: number;
  speedY: [number, number];
  drift: number;
} {
  switch (theme) {
    case 'christmas':
      return {
        colors: ['#FFFFFF', '#E0F2FE', '#BAE6FD', '#FEF08A'],
        shapes: ['circle'],
        count: 34,
        speedY: [0.45, 1.35],
        drift: 0.4,
      };
    case 'new_year':
      return {
        colors: ['#FDE047', '#F59E0B', '#FFFFFF', '#F472B6'],
        shapes: ['spark', 'circle', 'diamond'],
        count: 28,
        speedY: [-0.9, -0.25],
        drift: 0.45,
      };
    case 'eid_fitr':
    case 'eid_adha':
      return {
        colors: ['#FDE047', '#10B981', '#FBBF24', '#D1FAE5'],
        shapes: ['diamond', 'circle'],
        count: 22,
        speedY: [-0.55, -0.15],
        drift: 0.35,
      };
    case 'valentines':
      return {
        colors: ['#F41E83', '#FB7185', '#FDA4AF', '#E11D48'],
        shapes: ['heart', 'circle'],
        count: 18,
        speedY: [-0.7, -0.25],
        drift: 0.35,
      };
    case 'easter':
      return {
        colors: ['#E9D5FF', '#FDE68A', '#BBF7D0', '#FBCFE8'],
        shapes: ['circle', 'diamond'],
        count: 20,
        speedY: [0.25, 0.75],
        drift: 0.5,
      };
    case 'tz_independence':
    case 'tz_union':
      return {
        colors: ['#1EB53A', '#FCD116', '#00A3DD'],
        shapes: ['rect', 'circle'],
        count: 20,
        speedY: [0.35, 0.95],
        drift: 0.5,
      };
    case 'ke_madaraka':
    case 'ke_jamhuri':
      return {
        colors: ['#BB0000', '#006600', '#FFFFFF'],
        shapes: ['rect', 'circle'],
        count: 20,
        speedY: [0.35, 0.95],
        drift: 0.5,
      };
    case 'ug_independence':
      return {
        colors: ['#FCDC04', '#D90000', '#FFFFFF'],
        shapes: ['rect', 'circle'],
        count: 20,
        speedY: [0.35, 0.95],
        drift: 0.5,
      };
    case 'diwali':
      return {
        colors: ['#F59E0B', '#FDE047', '#E879F9', '#FB923C'],
        shapes: ['spark', 'circle'],
        count: 26,
        speedY: [-0.75, -0.25],
        drift: 0.3,
      };
    case 'chinese_new_year':
      return {
        colors: ['#FBBF24', '#EF4444', '#FDE047'],
        shapes: ['spark', 'diamond'],
        count: 24,
        speedY: [-0.65, -0.2],
        drift: 0.35,
      };
    case 'thanksgiving':
      return {
        colors: ['#EA580C', '#F59E0B', '#B45309', '#FDE68A'],
        shapes: ['rect', 'diamond'],
        count: 18,
        speedY: [0.35, 0.95],
        drift: 0.6,
      };
    case 'africa_day':
      return {
        colors: ['#22C55E', '#F59E0B', '#EF4444'],
        shapes: ['diamond', 'circle'],
        count: 18,
        speedY: [0.25, 0.75],
        drift: 0.4,
      };
    default:
      return {
        colors: ['#FDE047', '#F41E83', '#38BDF8'],
        shapes: ['circle', 'spark'],
        count: 18,
        speedY: [-0.45, -0.15],
        drift: 0.3,
      };
  }
}

function drawHeart(ctx: CanvasRenderingContext2D, size: number) {
  ctx.beginPath();
  ctx.moveTo(0, size * 0.35);
  ctx.bezierCurveTo(-size, -size * 0.3, -size * 0.6, -size * 1.1, 0, -size * 0.35);
  ctx.bezierCurveTo(size * 0.6, -size * 1.1, size, -size * 0.3, 0, size * 0.35);
  ctx.fill();
}

export const CelebrationAtmosphere: React.FC = () => {
  const { activeCelebration, festiveEnabled, isPlaybackActive, reducedMotion } = useCelebration();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [bgError, setBgError] = useState(false);

  const customBg = sanitizeExternalAssetUrl(activeCelebration?.customBackgroundUrl);
  useEffect(() => {
    setBgError(false);
  }, [customBg]);

  useEffect(() => {
    if (!activeCelebration || !festiveEnabled || isPlaybackActive || reducedMotion) {
      return undefined;
    }
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const isMobile = width < 768;
    const spec = getParticleSpec(activeCelebration.theme);
    const total = isMobile ? Math.max(10, Math.round(spec.count * 0.55)) : spec.count;

    const makeParticle = (scatterY: boolean): Particle => {
      const goingUp = spec.speedY[0] < 0;
      const vy = spec.speedY[0] + Math.random() * (spec.speedY[1] - spec.speedY[0]);
      return {
        x: Math.random() * width,
        y: scatterY ? Math.random() * height : goingUp ? height + 12 : -12,
        vx: (Math.random() - 0.5) * spec.drift * 2,
        vy,
        size: 2.2 + Math.random() * 4.2,
        alpha: 0.22 + Math.random() * 0.38,
        color: spec.colors[Math.floor(Math.random() * spec.colors.length)],
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.03,
        shape: spec.shapes[Math.floor(Math.random() * spec.shapes.length)],
      };
    };

    const particles: Particle[] = Array.from({ length: total }, () => makeParticle(true));

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vRot;

        if (p.y > height + 16 || p.y < -16 || p.x > width + 16 || p.x < -16) {
          Object.assign(p, makeParticle(false));
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;

        if (p.shape === 'circle' || p.shape === 'spark') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'rect') {
          ctx.fillRect(-p.size * 0.7, -p.size * 0.35, p.size * 1.4, p.size * 0.7);
        } else if (p.shape === 'diamond') {
          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.lineTo(p.size * 0.65, 0);
          ctx.lineTo(0, p.size);
          ctx.lineTo(-p.size * 0.65, 0);
          ctx.closePath();
          ctx.fill();
        } else if (p.shape === 'heart') {
          drawHeart(ctx, p.size * 0.9);
        }
        ctx.restore();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    };
  }, [activeCelebration, festiveEnabled, isPlaybackActive, reducedMotion]);

  if (!activeCelebration || !festiveEnabled) return null;

  const accent = activeCelebration.accentColor || '#F41E83';
  const secondary = activeCelebration.secondaryColor || '#F59E0B';

  return (
    <>
      {/* Subtle Ambient Seasonal Glow Layer */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[1] transition-opacity duration-700 ${
          isPlaybackActive ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {customBg && !bgError && (
          <img
            src={customBg}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBgError(true)}
            className="h-full w-full object-cover opacity-[0.11]"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 80% 42% at 50% 0%, ${accent}24 0%, transparent 65%), radial-gradient(ellipse 60% 35% at 88% 8%, ${secondary}1A 0%, transparent 60%)`,
          }}
        />
      </div>

      {/* Decorative Non-Blocking Top Garland Accent Line */}
      {!isPlaybackActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-0 inset-x-0 z-[55] h-[2px]"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${accent} 25%, ${secondary} 50%, ${accent} 75%, transparent 100%)`,
          }}
        />
      )}

      {/* GPU-Composited Lightweight Ambient Particle Canvas */}
      {!isPlaybackActive && !reducedMotion && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[15]"
        />
      )}
    </>
  );
};

/** Inline non-fixed celebration greeting bar inside <main> (respects header height budget) */
export const CelebrationBanner: React.FC<{ language: 'en' | 'sw' | string }> = ({ language }) => {
  const {
    activeCelebration,
    festiveEnabled,
    bannerDismissed,
    dismissBanner,
    reopenHolidayPopup,
    displayName,
    effectiveCountryCode,
    isPlaybackActive,
  } = useCelebration();

  if (!activeCelebration || !festiveEnabled || bannerDismissed || isPlaybackActive) return null;

  const isSw = language === 'sw';
  const greeting = formatGreetingText(
    isSw ? activeCelebration.greetingSw : activeCelebration.greetingEn,
    displayName
  );
  const country = effectiveCountryCode ? COUNTRY_LOOKUP[effectiveCountryCode] : null;
  const accent = activeCelebration.accentColor || '#F41E83';

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10 pt-[calc(4.5rem+env(safe-area-inset-top,0px))] md:pt-[4.75rem] pb-1">
      <div
        className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm backdrop-blur-md"
        style={{
          borderColor: `${accent}4D`,
          background: `linear-gradient(90deg, ${accent}22 0%, rgba(18,18,26,0.88) 55%, rgba(18,18,26,0.92) 100%)`,
        }}
      >
        <button
          type="button"
          onClick={reopenHolidayPopup}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <Sparkles className="h-4 w-4 shrink-0" style={{ color: accent }} />
          <span className="truncate font-display font-bold text-white">{greeting}</span>
          {country && !activeCelebration.countries.includes('GLOBAL') && (
            <span className="hidden sm:inline shrink-0 rounded bg-white/10 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
              {country.flag} {country.name}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Dismiss greeting banner"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

/** Floating Admin Preview Bar (only visible while Admin Live Preview Simulator is active) */
export const SimulationBanner: React.FC = () => {
  const { simulation, setSimulation, activeCelebration, localIsoDate, showSimulatedPopup } =
    useCelebration();

  if (!simulation) return null;

  const country = COUNTRY_LOOKUP[simulation.countryCode];

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[80] flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-400/50 bg-[#141118]/95 px-3.5 py-2 text-[11px] text-amber-100 shadow-2xl backdrop-blur-md max-w-[95vw]">
      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
        <Eye className="h-3.5 w-3.5" />
        Preview:
      </span>
      <span className="text-zinc-200">
        {country ? `${country.flag} ${country.code}` : simulation.countryCode} · {localIsoDate} ·{' '}
        {activeCelebration ? activeCelebration.name : 'Original NeliPlay'}
      </span>
      <button
        type="button"
        onClick={() => showSimulatedPopup()}
        className="rounded-md bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 px-2 py-1 font-semibold text-amber-200 transition-colors"
      >
        Test Popup
      </button>
      <button
        type="button"
        onClick={() => setSimulation(null)}
        className="rounded-md bg-white/10 hover:bg-white/20 px-2 py-1 font-semibold text-white transition-colors"
      >
        Exit Preview
      </button>
    </div>
  );
};
