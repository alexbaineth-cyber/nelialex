import React from 'react';
import { LanguageCode } from '../types/media';

interface TanzaniaBannerAdStripProps {
  visible: boolean;
  language: LanguageCode;
  placement: string;
  initialBannerIndex?: number;
  className?: string;
}

interface TanzaniaShowcasePairProps {
  visible: boolean;
  language: LanguageCode;
  placement: string;
  className?: string;
}

interface TanzaniaLeaderboardSliderProps {
  visible: boolean;
  language: LanguageCode;
  placement: string;
  className?: string;
}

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

/** Direct sponsor ads removed per request for a lighter, cleaner experience. */
export const TanzaniaBannerAdStrip: React.FC<TanzaniaBannerAdStripProps> = () => null;

export const TanzaniaShowcasePair: React.FC<TanzaniaShowcasePairProps> = () => null;

export const TanzaniaLeaderboardSlider728x90: React.FC<TanzaniaLeaderboardSliderProps> = () => null;

export const TanzaniaPlayerOverlayAd: React.FC<TanzaniaPlayerOverlayAdProps> = () => null;
