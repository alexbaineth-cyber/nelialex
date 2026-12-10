import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { NELIPLAY_LOGO_ICON, NELIPLAY_LOGO_WORD, NeliBrandWordmark } from './BrandMark';

interface SplashScreenProps {
  onComplete: () => void;
}

function playNeliCinemaIdent(audioCtxRef: React.MutableRefObject<AudioContext | null>): boolean {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') {
      return false;
    }

    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.32, now + 0.18);
    master.gain.exponentialRampToValueAtTime(0.24, now + 2.6);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 3.6);
    master.connect(ctx.destination);

    // 1. Deep cinema sub swell (C2 -> G2)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(65.41, now);
    subOsc.frequency.exponentialRampToValueAtTime(98.0, now + 1.4);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.exponentialRampToValueAtTime(0.55, now + 0.35);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 2.8);
    subOsc.connect(subGain).connect(master);
    subOsc.start(now);
    subOsc.stop(now + 2.9);

    // 2. Warm studio pad chord (C4, E4, G4, B4)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(420, now);
    padFilter.frequency.exponentialRampToValueAtTime(2200, now + 1.5);
    padFilter.connect(master);

    const chordFreqs = [261.63, 329.63, 392.0, 493.88];
    chordFreqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.12);
      gain.gain.setValueAtTime(0.0001, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.65);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
      osc.connect(gain).connect(padFilter);
      osc.start(now + 0.12);
      osc.stop(now + 3.25);
    });

    // 3. Signature NeliPlay double-note chime (G5 -> C6)
    const chimeNotes = [
      { freq: 783.99, start: 1.05, dur: 1.1 },
      { freq: 1046.5, start: 1.32, dur: 1.9 },
    ];
    chimeNotes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.28, now + start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain).connect(master);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.05);
    });

    return true;
  } catch {
    return false;
  }
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  const [fading, setFading] = useState(false);
  const [soundPlaying, setSoundPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const hasPlayedSoundRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const triggerSound = useCallback(() => {
    if (mutedRef.current || hasPlayedSoundRef.current) return;
    const played = playNeliCinemaIdent(audioCtxRef);
    if (played) {
      hasPlayedSoundRef.current = true;
      setSoundPlaying(true);
    }
  }, []);

  useEffect(() => {
    // Attempt immediate ident sound playback; if browser autoplay policy suspends AudioContext,
    // unlock automatically on first tap/keypress during the 4s splash.
    triggerSound();

    const unlock = () => {
      if (mutedRef.current || hasPlayedSoundRef.current) return;
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current
          .resume()
          .then(() => triggerSound())
          .catch(() => {});
      } else {
        triggerSound();
      }
    };

    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });

    const fadeTimer = window.setTimeout(() => setFading(true), 3600);
    const doneTimer = window.setTimeout(() => onCompleteRef.current(), 4000);

    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [triggerSound]);

  const handleToggleSound = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (muted) {
      setMuted(false);
      hasPlayedSoundRef.current = false;
      window.setTimeout(() => {
        playNeliCinemaIdent(audioCtxRef);
        setSoundPlaying(true);
      }, 20);
    } else {
      setMuted(true);
      setSoundPlaying(false);
      if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
        audioCtxRef.current.suspend().catch(() => {});
      }
    }
  };

  const handleSkipSplash = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFading(true);
    window.setTimeout(onComplete, 220);
  };

  return (
    <div
      className={`fixed inset-0 h-[100dvh] pt-safe pb-safe z-[90] flex flex-col items-center justify-center bg-[#0A0A0F] transition-opacity duration-400 select-none overflow-hidden ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Top Controls: Sound Toggle & Skip */}
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={handleToggleSound}
          aria-label={muted ? 'Unmute intro sound' : 'Mute intro sound'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/15 transition-colors min-h-[36px]"
        >
          {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-[#F41E83]" />}
          <span>{muted ? 'Muted' : soundPlaying ? 'Sound On' : 'Tap for Sound'}</span>
        </button>

        <button
          type="button"
          onClick={handleSkipSplash}
          className="rounded-lg border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/15 transition-colors min-h-[36px]"
        >
          Skip
        </button>
      </div>

      {/* Dual studio ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-80 w-80 rounded-full bg-[#F41E83]/22 blur-3xl -translate-x-12 -translate-y-8"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-80 w-80 rounded-full bg-[#0099FF]/16 blur-3xl translate-x-12 translate-y-8"
      />

      <div className="relative z-10 flex flex-col items-center gap-6 px-6 text-center">
        {/* User's NeliPlay Logo Icon */}
        <div className="relative flex items-center justify-center">
          <div className="absolute -inset-2 rounded-[28px] bg-gradient-to-tr from-[#FF7A1A]/35 via-[#F41E83]/35 to-[#0099FF]/35 blur-lg animate-pulse" />
          <div className="relative h-28 w-28 sm:h-32 sm:w-32 overflow-hidden rounded-3xl bg-white shadow-[0_16px_55px_rgba(244,30,131,0.42)] ring-2 ring-white/25">
            <img
              src={NELIPLAY_LOGO_ICON}
              alt="NeliPlay"
              draggable={false}
              className="h-full w-full object-cover scale-110"
            />
          </div>
        </div>

        {/* User's NeliPlay Wordmark Logo */}
        <div className="flex flex-col items-center gap-2">
          <div className="inline-flex items-center justify-center rounded-xl bg-white/95 px-5 py-2 shadow-xl">
            <img
              src={NELIPLAY_LOGO_WORD}
              alt="NeliPlay"
              draggable={false}
              className="h-8 sm:h-9 w-auto object-contain"
            />
          </div>
          <NeliBrandWordmark className="sr-only" />
          <p className="mt-1 text-xs font-semibold tracking-[0.22em] uppercase text-zinc-400">
            Cinema · Swahili · Live TV
          </p>
        </div>

        {/* 4-Second Cinema Progress Bar */}
        <div className="mt-1 h-1.5 w-48 overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-full origin-left animate-[neliSplashBar_3.6s_ease-out_forwards] rounded-full bg-gradient-to-r from-[#FF7A1A] via-[#F41E83] to-[#0099FF]" />
        </div>
      </div>
    </div>
  );
};
