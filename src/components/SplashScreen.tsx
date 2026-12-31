import React, { useEffect, useRef, useState } from 'react';
import { NeliBrandWordmark, NeliLogoMark } from './BrandMark';
import { useCelebration } from '../lib/celebrationContext';

interface SplashScreenProps {
  onComplete: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  const { activeCelebration, festiveEnabled } = useCelebration();
  const [wordVisible, setWordVisible] = useState(false);
  const [fading, setFading] = useState(false);
  const completedRef = useRef(false);
  const splashAccent =
    festiveEnabled && activeCelebration?.accentColor ? activeCelebration.accentColor : '#F41E83';
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const finishNow = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    setFading(true);
    window.setTimeout(() => onCompleteRef.current(), 180);
  };

  useEffect(() => {
    const revealTimer = window.setTimeout(() => setWordVisible(true), 280);
    const fadeTimer = window.setTimeout(() => {
      if (completedRef.current) return;
      setFading(true);
    }, 950);
    const doneTimer = window.setTimeout(() => {
      if (completedRef.current) return;
      completedRef.current = true;
      onCompleteRef.current();
    }, 1220);

    return () => {
      window.clearTimeout(revealTimer);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  return (
    <div
      onClick={finishNow}
      role="presentation"
      className={`fixed inset-0 h-[100dvh] pt-safe pb-safe z-[90] flex flex-col items-center justify-center bg-[#040407] transition-all duration-300 ease-out select-none overflow-hidden cursor-pointer ${
        fading ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(ellipse at center, ${splashAccent}1F 0%, rgba(4,4,7,0.92) 58%, #040407 100%)`,
        }}
      />

      <div className="relative z-10 flex flex-col items-center justify-center px-4 text-center max-w-full">
        <div className="flex items-center justify-center">
          <div className="relative flex items-center justify-center shrink-0 transition-transform duration-300 ease-out">
            <NeliLogoMark
              size={wordVisible ? 80 : 96}
              className="rounded-2xl transition-all duration-300 ease-out"
            />
          </div>

          <div
            className={`overflow-hidden transition-all duration-300 ease-out flex items-center ${
              wordVisible
                ? 'max-w-[260px] sm:max-w-[420px] ml-3.5 sm:ml-5 opacity-100'
                : 'max-w-0 ml-0 opacity-0'
            }`}
          >
            {wordVisible && (
              <div className="flex flex-col items-start text-left">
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

        <div className="mt-6 h-0.5 w-32 sm:w-40 overflow-hidden rounded-full bg-white/12">
          <div
            className="h-full w-full origin-left animate-[neliSplashBar_0.95s_ease-out_forwards] rounded-full"
            style={{ backgroundColor: splashAccent }}
          />
        </div>
      </div>
    </div>
  );
};
