import React from 'react';
import { LanguageCode } from '../types/media';

/** Ad-block gate disabled while ads are turned off for a lightweight experience. */
export const AdBlockGate: React.FC<{
  language: LanguageCode;
  authResolved?: boolean;
}> = () => null;
