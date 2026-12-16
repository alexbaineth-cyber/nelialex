export const CLASSIC_BRAND_WHATSAPP_NUMBER = '255789287889';
export const CLASSIC_BRAND_DISPLAY_PHONE = '+255 789 287 889';

export type TanzaniaAdFormat = 'banner' | 'showcase';

export interface TanzaniaSponsorAdItem {
  id: string;
  format: TanzaniaAdFormat;
  imageUrl: string;
  title: string;
  alt: string;
  whatsappPrefill: string;
}

export const TANZANIA_WIDE_BANNERS: TanzaniaSponsorAdItem[] = [
  {
    id: 'classic-brand-services-banner',
    format: 'banner',
    imageUrl: '/assets/aistudio/Classic_Brand_Tanzania_Services_Banner_5f5625dc.png',
    title: 'Classic Brand Tanzania — Stationery, Printing, Branding & Design',
    alt: 'Classic Brand Tanzania Services — Printing, Branding, Stationery, Graduation Sashes, Online Services, Graphic Designing (+255789287889)',
    whatsappPrefill:
      'Habari Classic Brand Tanzania, nimeona tangazo lenu kwenye slider ya NeliPlay. Nahitaji maelezo ya huduma zenu.',
  },
  {
    id: 'classic-brand-partnership-official',
    format: 'banner',
    imageUrl: '/assets/aistudio/NeliPlay___Classic_Brand_Partnership-2_5c2520ca.png',
    title: 'NeliPlay × Classic Brand Tanzania Official Partnership',
    alt: 'NeliPlay and Classic Brand Tanzania Official Partnership — Entertainment, Printing, Branding and Design',
    whatsappPrefill:
      'Habari Classic Brand Tanzania, nimeona tangazo lenu la Official Partnership kwenye NeliPlay. Naomba maelezo ya huduma zenu.',
  },
  {
    id: 'classic-brand-partnership-media',
    format: 'banner',
    imageUrl: '/assets/aistudio/NeliPlay_and_Classic_Brand_Partnership-1_17c07f22.png',
    title: 'NeliPlay Entertainment × Classic Brand Tanzania',
    alt: 'NeliPlay Entertainment & Digital Media partnered with Classic Brand Tanzania Print, Brand and Design',
    whatsappPrefill:
      'Habari Classic Brand Tanzania, nimeona tangazo lenu kwenye NeliPlay. Naomba kujua huduma na bei zenu.',
  },
];

export const TANZANIA_PLAYER_OVERLAY_AD: TanzaniaSponsorAdItem = {
  id: 'classic-brand-player-showcase',
  format: 'showcase',
  imageUrl: '/assets/aistudio/Classic_Brand_Tanzania_Services_Showcase-2_4fbf6ef2.png',
  title: 'Classic Brand Tanzania — Stationery, Printing & Branding',
  alt: 'Classic Brand Tanzania — Stationery, Printing, Branding, Graduation Sashes, Online Services & Delivery (+255789287889)',
  whatsappPrefill:
    'Habari Classic Brand Tanzania, nimeona tangazo lenu nikicheza filamu kwenye NeliPlay. Naomba maelezo ya huduma na bei zenu.',
};

export const TANZANIA_SHOWCASE_POSTERS: TanzaniaSponsorAdItem[] = [
  {
    id: 'classic-brand-showcase-stationery',
    format: 'showcase',
    imageUrl: '/assets/aistudio/Classic_Brand_Tanzania_Services_Showcase-2_4fbf6ef2.png',
    title: 'Classic Brand Tanzania — Printing, Stationery & Branding',
    alt: 'Classic Brand Tanzania Stationery, T-shirt & Jersey Printing, Graduation Sashes, Online Services, Gift Wrapping, Graphic Designing (+255789287889)',
    whatsappPrefill:
      'Habari Classic Brand Tanzania, nimeona bango lenu la huduma kwenye NeliPlay. Ningependa kuweka oda au kuulizia huduma.',
  },
  {
    id: 'classic-brand-showcase-print',
    format: 'showcase',
    imageUrl: '/assets/aistudio/Classic_Brand_Tanzania_Print_Showcase-1_d2ce2284.png',
    title: 'Classic Brand Tanzania — Business Cards, Flyers, Stickers & Delivery',
    alt: 'Classic Brand Tanzania Print Showcase — Business Cards, Flyers, Banners, T-Shirts, Graduation Sashes and Delivery (+255789287889)',
    whatsappPrefill:
      'Habari Classic Brand Tanzania, nimeona tangazo lenu la Print Showcase kwenye NeliPlay. Naomba maelezo na bei ya kazi.',
  },
];

export function buildClassicBrandWhatsAppUrl(prefillMessage?: string): string {
  const message =
    prefillMessage ||
    'Habari Classic Brand Tanzania, nimeona tangazo lenu kwenye NeliPlay naomba maelezo ya huduma zenu.';
  return `https://wa.me/${CLASSIC_BRAND_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

export function isTanzaniaCountry(
  countryCode?: string | null,
  countryName?: string | null
): boolean {
  const normalizedCode = (countryCode || '').trim().toUpperCase();
  const normalizedName = (countryName || '').trim().toLowerCase();
  return normalizedCode === 'TZ' || normalizedName === 'tanzania';
}
