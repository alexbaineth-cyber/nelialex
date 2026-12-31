export interface TanzaniaSponsorAdItem {
  id: string;
  title: string;
  imageUrl: string;
  fallbackImageUrl?: string;
  whatsappPrefill: string;
}

export const CLASSIC_BRAND_DISPLAY_PHONE = '+255 628 451 642';
export const CLASSIC_BRAND_WHATSAPP_NUMBER = '255628451642';

export function isTanzaniaCountry(countryCode?: string | null, countryName?: string | null): boolean {
  const code = (countryCode || '').trim().toUpperCase();
  if (code === 'TZ') return true;
  const name = (countryName || '').trim().toLowerCase();
  return name === 'tanzania' || name.includes('tanzania');
}

export const TANZANIA_WIDE_BANNERS: TanzaniaSponsorAdItem[] = [];
export const TANZANIA_PLAYER_OVERLAY_AD: TanzaniaSponsorAdItem | null = null;
export const TANZANIA_SHOWCASE_POSTERS: TanzaniaSponsorAdItem[] = [];

export function buildClassicBrandWhatsAppUrl(prefillMessage?: string): string {
  const msg = prefillMessage || 'Habari Classic Brand Tanzania';
  return `https://wa.me/${CLASSIC_BRAND_WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`;
}
