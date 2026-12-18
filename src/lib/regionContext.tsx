import React, { createContext, useContext } from 'react';
import { LanguageCode } from '../types/media';

export interface ViewerRegionInfo {
  countryCode: string | null;
  countryName: string | null;
  language: LanguageCode | null;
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
}

const RegionContext = createContext<RegionContextValue>({
  countryCode: null,
  countryName: null,
  language: null,
  isSwahiliPriorityRegion: false,
});

export const RegionProvider: React.FC<{
  value: ViewerRegionInfo;
  children: React.ReactNode;
}> = ({ value, children }) => {
  const isSwahiliPriorityRegion = isSwahiliPriorityCountry(
    value.countryCode,
    value.countryName
  );
  return (
    <RegionContext.Provider value={{ ...value, isSwahiliPriorityRegion }}>
      {children}
    </RegionContext.Provider>
  );
};

export function useViewerRegion(): RegionContextValue {
  return useContext(RegionContext);
}
