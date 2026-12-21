import React, { createContext, useContext } from 'react';
import { LanguageCode } from '../types/media';
import { isTanzaniaCountry } from '../data/tanzaniaAds';

export interface ViewerRegionInfo {
  countryCode: string | null;
  countryName: string | null;
  language: LanguageCode | null;
  regionResolved?: boolean;
}

/**
 * Returns true ONLY for Tanzania (TZ) and Kenya (KE), where Dual-Audio Swahili
 * movies display as "Swahili" and prioritize Swahili narration first.
 * Every other country sees Dual-Audio Swahili movies labeled as "Dual Audio".
 */
export function isSwahiliPriorityCountry(
  countryCode?: string | null,
  countryName?: string | null
): boolean {
  const code = (countryCode || '').trim().toUpperCase();
  if (code === 'TZ' || code === 'KE') return true;
  const name = (countryName || '').trim().toLowerCase();
  return name === 'tanzania' || name === 'kenya' || name.includes('tanzania') || name.includes('kenya');
}

interface RegionContextValue extends ViewerRegionInfo {
  isSwahiliPriorityRegion: boolean;
  regionResolved: boolean;
  showAdsterraAds: boolean;
}

const RegionContext = createContext<RegionContextValue>({
  countryCode: null,
  countryName: null,
  language: null,
  isSwahiliPriorityRegion: false,
  regionResolved: false,
  showAdsterraAds: false,
});

export const RegionProvider: React.FC<{
  value: ViewerRegionInfo;
  children: React.ReactNode;
}> = ({ value, children }) => {
  const isSwahiliPriorityRegion = isSwahiliPriorityCountry(
    value.countryCode,
    value.countryName
  );
  const regionResolved = Boolean(value.regionResolved);
  // Keep Adsterra/VAST enabled in all regions (placed in separate slots from Classic Brand TZ direct ads)
  const showAdsterraAds = true;

  return (
    <RegionContext.Provider
      value={{ ...value, isSwahiliPriorityRegion, regionResolved, showAdsterraAds }}
    >
      {children}
    </RegionContext.Provider>
  );
};

export function useViewerRegion(): RegionContextValue {
  return useContext(RegionContext);
}
