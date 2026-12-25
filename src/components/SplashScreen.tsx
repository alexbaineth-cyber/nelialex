import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NeliBrandWordmark, NeliLogoMark } from './BrandMark';
import { useCelebration } from '../lib/celebrationContext';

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
    master.gain.exponentialRampToValueAtTime(0.34, now + 0.16);
    master.gain.exponentialRampToValueAtTime(0.24, now + 2.6);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 3.6);
    master.connect(ctx.destination);

    // 1. Deep Netflix-style cinema sub impact + swell (C2 -> G2)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(65.41, now);
    subOsc.frequency.exponentialRampToValueAtTime(98.0, now + 1.35);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.exponentialRampToValueAtTime(0.58, now + 0.28);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 2.8);
    subOsc.connect(subGain).connect(master);
    subOsc.start(now);
    subOsc.stop(now + 2.9);

    // 2. Warm studio pad chord (C4, E4, G4, B4)
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(380, now);
    padFilter.frequency.exponentialRampToValueAtTime(2400, now + 1.45);
    padFilter.connect(master);

    const chordFreqs = [261.63, 329.63, 392.0, 493.88];
    chordFreqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.1);
      gain.gain.setValueAtTime(0.0001, now + 0.1);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.65);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
      osc.connect(gain).connect(padFilter);
      osc.start(now + 0.1);
      osc.stop(now + 3.25);
    });

    // 3. Signature NeliPlay double-note chime timed with wordmark reveal (G5 -> C6)
    const chimeNotes = [
      { freq: 783.99, start: 1.08, dur: 1.1 },
      { freq: 1046.5, start: 1.32, dur: 1.9 },
    ];
    chimeNotes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.3, now + start + 0.04);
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
  const { activeCelebration, festiveEnabled } = useCelebration();
  const [wordVisible, setWordVisible] = useState(false);
  const [fading, setFading] = useState(false);
  const splashAccent =
    festiveEnabled && activeCelebration?.accentColor ? activeCelebration.accentColor : '#F41E83';
  const audioCtxRef = useRef<AudioContext | null>(null);
  const hasPlayedSoundRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const triggerSound = useCallback(() => {
    if (hasPlayedSoundRef.current) return;
    const played = playNeliCinemaIdent(audioCtxRef);
    if (played) {
      hasPlayedSoundRef.current = true;
    }
  }, []);

  useEffect(() => {
    triggerSound();

    const unlock = () => {
      if (hasPlayedSoundRef.current) return;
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

    // Beat 1 (0s-1.15s): Logo pop in dead center -> Beat 2 (1.15s): Slide & reveal NeliPlay wordmark
    const revealTimer = window.setTimeout(() => setWordVisible(true), 1120);
    // Beat 3 (3.55s-4.0s): Netflix-style zoom-through fade out
    const fadeTimer = window.setTimeout(() => setFading(true), 3550);
    const doneTimer = window.setTimeout(() => onCompleteRef.current(), 4000);

    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.clearTimeout(revealTimer);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [triggerSound]);

  return (
    <div
      className={`fixed inset-0 h-[100dvh] pt-safe pb-safe z-[90] flex flex-col items-center justify-center bg-[#040407] transition-all duration-500 ease-out select-none overflow-hidden ${
        fading ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >

      {/* Subtle Cinema Theater Vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(ellipse at center, ${splashAccent}1F 0%, rgba(4,4,7,0.92) 58%, #040407 100%)`,
        }}
      />

      {/* Main TV Theater Stage */}
      <div className="relative z-10 flex flex-col items-center justify-center px-4 text-center max-w-full">
        {/* Horizontal Cinema Lockup: Icon animates center -> slides smoothly as NeliPlay word emerges */}
        <div className="flex items-center justify-center">
          {/* Animated NeliPlay Icon (preserves official N shape with optional seasonal frame) */}
          <div className="relative flex items-center justify-center shrink-0 animate-[neliLogoPop_0.95s_cubic-bezier(0.22,1,0.36,1)_forwards] transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]">
            <div className="relative">
              <NeliLogoMark
                size={wordVisible ? 88 : 104}
                className="rounded-2xl sm:rounded-3xl shadow-2xl transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
              />
              {/* Subtle Cinema Light Sweep */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl sm:rounded-3xl"
              >
                <div className="h-full w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent animate-[neliSheenSweep_1.1s_ease-in-out_0.45s_forwards]" />
              </div>
            </div>
          </div>

          {/* Emerging NeliPlay Wordmark */}
          <div
            className={`overflow-hidden transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] flex items-center ${
              wordVisible
                ? 'max-w-[260px] sm:max-w-[420px] ml-3.5 sm:ml-6 opacity-100'
                : 'max-w-0 ml-0 opacity-0'
            }`}
          >
            {wordVisible && (
              <div className="flex flex-col items-start text-left animate-[neliWordReveal_0.75s_cubic-bezier(0.22,1,0.36,1)_forwards]">
                <NeliBrandWordmark className="text-4xl min-[400px]:text-5xl sm:text-6xl font-black leading-none" />
                {festiveEnabled && activeCelebration && (
                  <span
                    className="mt-1.5 text-xs sm:text-sm font-semibold tracking-wide"
                    style={{ color: activeCelebration.secondaryColor || '#FDE047' }}
                  >
                    {activeCelebration.name}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Minimal Cinema Progress Bar */}
        <div
          className={`mt-8 h-0.5 w-36 sm:w-44 overflow-hidden rounded-full bg-white/12 transition-opacity duration-500 ${
            wordVisible ? 'opacity-100' : 'opacity-65'
          }`}
        >
          <div
            className="h-full w-full origin-left animate-[neliSplashBar_3.55s_ease-out_forwards] rounded-full"
            style={{ backgroundColor: splashAccent }}
          />
        </div>
      </div>
    </div>
  );
};
