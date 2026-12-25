export type CelebrationThemeKey =
  | 'christmas'
  | 'new_year'
  | 'eid_fitr'
  | 'eid_adha'
  | 'easter'
  | 'valentines'
  | 'tz_independence'
  | 'tz_union'
  | 'ke_madaraka'
  | 'ke_jamhuri'
  | 'ug_independence'
  | 'diwali'
  | 'chinese_new_year'
  | 'thanksgiving'
  | 'africa_day'
  | 'national_day'
  | 'appreciation';

export type HolidayRuleType = 'fixed' | 'date_range' | 'easter' | 'eid_fitr' | 'eid_adha' | 'us_thanksgiving' | 'ca_thanksgiving' | 'diwali' | 'chinese_new_year';

export interface CelebrationDefinition {
  id: string;
  name: string;
  theme: CelebrationThemeKey;
  enabled: boolean;
  priority: number;
  countries: string[];
  ruleType: HolidayRuleType;
  month?: number;
  day?: number;
  startDate?: string;
  endDate?: string;
  daysBefore: number;
  daysAfter: number;
  greetingEn: string;
  greetingSw: string;
  messageEn: string;
  messageSw: string;
  taglineEn: string;
  taglineSw: string;
  ctaEn: string;
  ctaSw: string;
  accentColor: string;
  secondaryColor: string;
  customLogoUrl?: string;
  customBackgroundUrl?: string;
  isBuiltIn?: boolean;
}

export interface AppreciationMessageConfig {
  enabled: boolean;
  id: string;
  titleEn: string;
  titleSw: string;
  messageEn: string;
  messageSw: string;
  ctaEn: string;
  ctaSw: string;
}

export interface CelebrationsStoreConfig {
  enabled: boolean;
  forceOverrideId: string | null;
  islamicDayOffset: number;
  customHolidays: CelebrationDefinition[];
  disabledBuiltInIds: string[];
  builtInOverrides: Record<string, Partial<CelebrationDefinition>>;
  appreciation: AppreciationMessageConfig;
  updatedAt: number;
}

export interface ActiveCelebration extends CelebrationDefinition {
  eventKey: string;
  eventDate: string;
  windowStart: string;
  windowEnd: string;
  year: number;
}

export interface CountryOption {
  code: string;
  name: string;
  flag: string;
  defaultTimezone: string;
  defaultLang?: 'en' | 'sw' | 'fr' | 'es' | 'pt' | 'ar' | 'zh' | 'hi' | 'ko' | 'de';
}

export const COUNTRY_OPTIONS: CountryOption[] = [
  { code: 'TZ', name: 'Tanzania', flag: '🇹🇿', defaultTimezone: 'Africa/Dar_es_Salaam', defaultLang: 'sw' },
  { code: 'KE', name: 'Kenya', flag: '🇰🇪', defaultTimezone: 'Africa/Nairobi', defaultLang: 'sw' },
  { code: 'UG', name: 'Uganda', flag: '🇺🇬', defaultTimezone: 'Africa/Kampala', defaultLang: 'en' },
  { code: 'RW', name: 'Rwanda', flag: '🇷🇼', defaultTimezone: 'Africa/Kigali', defaultLang: 'en' },
  { code: 'BI', name: 'Burundi', flag: '🇧🇮', defaultTimezone: 'Africa/Bujumbura', defaultLang: 'fr' },
  { code: 'CD', name: 'DR Congo', flag: '🇨🇩', defaultTimezone: 'Africa/Kinshasa', defaultLang: 'fr' },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬', defaultTimezone: 'Africa/Lagos', defaultLang: 'en' },
  { code: 'GH', name: 'Ghana', flag: '🇬🇭', defaultTimezone: 'Africa/Accra', defaultLang: 'en' },
  { code: 'ZA', name: 'South Africa', flag: '🇿🇦', defaultTimezone: 'Africa/Johannesburg', defaultLang: 'en' },
  { code: 'ZM', name: 'Zambia', flag: '🇿🇲', defaultTimezone: 'Africa/Lusaka', defaultLang: 'en' },
  { code: 'ZW', name: 'Zimbabwe', flag: '🇿🇼', defaultTimezone: 'Africa/Harare', defaultLang: 'en' },
  { code: 'MW', name: 'Malawi', flag: '🇲🇼', defaultTimezone: 'Africa/Blantyre', defaultLang: 'en' },
  { code: 'MZ', name: 'Mozambique', flag: '🇲🇿', defaultTimezone: 'Africa/Maputo', defaultLang: 'pt' },
  { code: 'ET', name: 'Ethiopia', flag: '🇪🇹', defaultTimezone: 'Africa/Addis_Ababa', defaultLang: 'en' },
  { code: 'EG', name: 'Egypt', flag: '🇪🇬', defaultTimezone: 'Africa/Cairo', defaultLang: 'ar' },
  { code: 'MA', name: 'Morocco', flag: '🇲🇦', defaultTimezone: 'Africa/Casablanca', defaultLang: 'ar' },
  { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦', defaultTimezone: 'Asia/Riyadh', defaultLang: 'ar' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪', defaultTimezone: 'Asia/Dubai', defaultLang: 'ar' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', defaultTimezone: 'Europe/London', defaultLang: 'en' },
  { code: 'US', name: 'United States', flag: '🇺🇸', defaultTimezone: 'America/New_York', defaultLang: 'en' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦', defaultTimezone: 'America/Toronto', defaultLang: 'en' },
  { code: 'FR', name: 'France', flag: '🇫🇷', defaultTimezone: 'Europe/Paris', defaultLang: 'fr' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪', defaultTimezone: 'Europe/Berlin', defaultLang: 'de' },
  { code: 'ES', name: 'Spain', flag: '🇪🇸', defaultTimezone: 'Europe/Madrid', defaultLang: 'es' },
  { code: 'PT', name: 'Portugal', flag: '🇵🇹', defaultTimezone: 'Europe/Lisbon', defaultLang: 'pt' },
  { code: 'BR', name: 'Brazil', flag: '🇧🇷', defaultTimezone: 'America/Sao_Paulo', defaultLang: 'pt' },
  { code: 'MX', name: 'Mexico', flag: '🇲🇽', defaultTimezone: 'America/Mexico_City', defaultLang: 'es' },
  { code: 'IN', name: 'India', flag: '🇮🇳', defaultTimezone: 'Asia/Kolkata', defaultLang: 'hi' },
  { code: 'CN', name: 'China', flag: '🇨🇳', defaultTimezone: 'Asia/Shanghai', defaultLang: 'zh' },
  { code: 'KR', name: 'South Korea', flag: '🇰🇷', defaultTimezone: 'Asia/Seoul', defaultLang: 'ko' },
  { code: 'JP', name: 'Japan', flag: '🇯🇵', defaultTimezone: 'Asia/Tokyo', defaultLang: 'en' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺', defaultTimezone: 'Australia/Sydney', defaultLang: 'en' },
];

export const AFRICA_COUNTRIES = [
  'TZ', 'KE', 'UG', 'RW', 'BI', 'CD', 'NG', 'GH', 'ZA', 'ZM', 'ZW', 'MW', 'MZ', 'ET', 'EG', 'MA', 'DZ', 'TN', 'SD', 'SO', 'CM', 'SN', 'CI', 'AO', 'NA', 'BW',
];

export const COUNTRY_LOOKUP: Record<string, CountryOption> = Object.fromEntries(
  COUNTRY_OPTIONS.map((c) => [c.code, c])
);

export const BUILT_IN_CELEBRATIONS: CelebrationDefinition[] = [
  {
    id: 'christmas',
    name: 'Christmas',
    theme: 'christmas',
    enabled: true,
    priority: 100,
    countries: ['GLOBAL'],
    ruleType: 'fixed',
    month: 12,
    day: 25,
    daysBefore: 2,
    daysAfter: 1,
    greetingEn: 'Merry Christmas, {name}!',
    greetingSw: 'Heri ya Krismasi, {name}!',
    messageEn: 'May your Christmas be filled with joy, peace, warmth and unforgettable movie moments.',
    messageSw: 'Krismasi yako ijae furaha, amani, upendo na nyakati nzuri za burudani.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante Sana!',
    accentColor: '#E11D48',
    secondaryColor: '#F59E0B',
    isBuiltIn: true,
  },
  {
    id: 'new_year',
    name: 'New Year',
    theme: 'new_year',
    enabled: true,
    priority: 100,
    countries: ['GLOBAL'],
    ruleType: 'fixed',
    month: 1,
    day: 1,
    daysBefore: 1,
    daysAfter: 2,
    greetingEn: 'Happy New Year, {name}!',
    greetingSw: 'Heri ya Mwaka Mpya, {name}!',
    messageEn: 'Thank you for being part of our journey. We wish you an inspiring and joyful year ahead.',
    messageSw: 'Asante kwa kuwa sehemu ya familia ya NeliPlay. Tunakutakia mwaka mpya wenye mafanikio.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Cheers!',
    ctaSw: 'Asante!',
    accentColor: '#F59E0B',
    secondaryColor: '#FDE047',
    isBuiltIn: true,
  },
  {
    id: 'eid_fitr',
    name: 'Eid al-Fitr',
    theme: 'eid_fitr',
    enabled: true,
    priority: 98,
    countries: ['GLOBAL'],
    ruleType: 'eid_fitr',
    daysBefore: 0,
    daysAfter: 2,
    greetingEn: 'Eid Mubarak, {name}!',
    greetingSw: 'Eid Mubarak, {name}!',
    messageEn: 'May this blessed Eid al-Fitr bring peace, happiness and prosperity to you and your family.',
    messageSw: 'Eid al-Fitr hii yenye baraka ikuletee amani, furaha na mafanikio kwako na familia yako.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Eid Mubarak!',
    ctaSw: 'Asante Sana!',
    accentColor: '#10B981',
    secondaryColor: '#FBBF24',
    isBuiltIn: true,
  },
  {
    id: 'eid_adha',
    name: 'Eid al-Adha',
    theme: 'eid_adha',
    enabled: true,
    priority: 96,
    countries: ['GLOBAL'],
    ruleType: 'eid_adha',
    daysBefore: 0,
    daysAfter: 2,
    greetingEn: 'Eid al-Adha Mubarak, {name}!',
    greetingSw: 'Eid al-Adha Mubarak, {name}!',
    messageEn: 'Wishing you a blessed Eid al-Adha filled with gratitude, faith, peace and togetherness.',
    messageSw: 'Tunakutakia Eid al-Adha njema yenye baraka, imani, amani na upendo wa familia.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#14B8A6',
    secondaryColor: '#F59E0B',
    isBuiltIn: true,
  },
  {
    id: 'tz_independence',
    name: 'Tanzania Independence Day',
    theme: 'tz_independence',
    enabled: true,
    priority: 94,
    countries: ['TZ'],
    ruleType: 'fixed',
    month: 12,
    day: 9,
    daysBefore: 1,
    daysAfter: 1,
    greetingEn: 'Happy Independence Day, Tanzania, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru, {name}!',
    messageEn: 'Together celebrating a stronger, prouder and united Tanzania on Uhuru Day.',
    messageSw: 'Pamoja tukisherehekea Tanzania yenye amani, umoja na fahari katika Siku ya Uhuru.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante Tanzania!',
    accentColor: '#1EB53A',
    secondaryColor: '#FCD116',
    isBuiltIn: true,
  },
  {
    id: 'tz_union',
    name: 'Tanzania Union Day',
    theme: 'tz_union',
    enabled: true,
    priority: 88,
    countries: ['TZ'],
    ruleType: 'fixed',
    month: 4,
    day: 26,
    daysBefore: 0,
    daysAfter: 1,
    greetingEn: 'Happy Union Day, {name}!',
    greetingSw: 'Heri ya Siku ya Muungano, {name}!',
    messageEn: 'Celebrating the unity, heritage and shared strength of the United Republic of Tanzania.',
    messageSw: 'Tunasherehekea umoja, historia na nguvu ya Jamhuri ya Muungano wa Tanzania.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#00A3DD',
    secondaryColor: '#FCD116',
    isBuiltIn: true,
  },
  {
    id: 'ke_madaraka',
    name: 'Kenya Madaraka Day',
    theme: 'ke_madaraka',
    enabled: true,
    priority: 92,
    countries: ['KE'],
    ruleType: 'fixed',
    month: 6,
    day: 1,
    daysBefore: 1,
    daysAfter: 1,
    greetingEn: 'Happy Madaraka Day, {name}!',
    greetingSw: 'Heri ya Siku ya Madaraka, {name}!',
    messageEn: 'Celebrating Kenya’s resilience, spirit of self-rule and vibrant cultural pride.',
    messageSw: 'Tunasherehekea siku ya Madaraka na mafanikio ya taifa tukufu la Kenya.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante Kenya!',
    accentColor: '#BB0000',
    secondaryColor: '#006600',
    isBuiltIn: true,
  },
  {
    id: 'ke_jamhuri',
    name: 'Kenya Jamhuri Day',
    theme: 'ke_jamhuri',
    enabled: true,
    priority: 92,
    countries: ['KE'],
    ruleType: 'fixed',
    month: 12,
    day: 12,
    daysBefore: 1,
    daysAfter: 1,
    greetingEn: 'Happy Jamhuri Day, {name}!',
    greetingSw: 'Heri ya Siku ya Jamhuri, {name}!',
    messageEn: 'Wishing every viewer across Kenya a proud and joyful Jamhuri Day celebration.',
    messageSw: 'Tunawatakia Wakenya wote sherehe njema za Siku ya Jamhuri.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante Kenya!',
    accentColor: '#006600',
    secondaryColor: '#BB0000',
    isBuiltIn: true,
  },
  {
    id: 'ke_mashujaa',
    name: 'Kenya Mashujaa Day',
    theme: 'ke_madaraka',
    enabled: true,
    priority: 82,
    countries: ['KE'],
    ruleType: 'fixed',
    month: 10,
    day: 20,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Mashujaa Day, {name}!',
    greetingSw: 'Heri ya Siku ya Mashujaa, {name}!',
    messageEn: 'Honoring the heroes who shaped Kenya’s freedom, progress and unity.',
    messageSw: 'Tunawaenzi mashujaa wote waliojenga uhuru na maendeleo ya Kenya.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#BB0000',
    secondaryColor: '#006600',
    isBuiltIn: true,
  },
  {
    id: 'ug_independence',
    name: 'Uganda Independence Day',
    theme: 'ug_independence',
    enabled: true,
    priority: 92,
    countries: ['UG'],
    ruleType: 'fixed',
    month: 10,
    day: 9,
    daysBefore: 1,
    daysAfter: 1,
    greetingEn: 'Happy Independence Day, Uganda, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru Uganda, {name}!',
    messageEn: 'Celebrating the Pearl of Africa — unity, culture and unforgettable stories.',
    messageSw: 'Tunasherehekea Lulu ya Afrika — umoja, utamaduni na burudani isiyosahaulika.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante Uganda!',
    accentColor: '#FCDC04',
    secondaryColor: '#D90000',
    isBuiltIn: true,
  },
  {
    id: 'easter',
    name: 'Easter',
    theme: 'easter',
    enabled: true,
    priority: 86,
    countries: ['GLOBAL'],
    ruleType: 'easter',
    daysBefore: 2,
    daysAfter: 1,
    greetingEn: 'Happy Easter, {name}!',
    greetingSw: 'Heri ya Pasaka, {name}!',
    messageEn: 'May this Easter bring renewed hope, joy and blessings to you and your family.',
    messageSw: 'Pasaka hii ikuletee tumaini jipya, furaha na baraka nyingi kwako na familia yako.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante Sana!',
    accentColor: '#A855F7',
    secondaryColor: '#FBBF24',
    isBuiltIn: true,
  },
  {
    id: 'diwali',
    name: 'Diwali',
    theme: 'diwali',
    enabled: true,
    priority: 84,
    countries: ['IN', 'NP', 'SG', 'MY', 'GB', 'US', 'CA', 'TZ', 'KE', 'UG', 'ZA'],
    ruleType: 'diwali',
    daysBefore: 1,
    daysAfter: 1,
    greetingEn: 'Happy Diwali, {name}!',
    greetingSw: 'Heri ya Diwali, {name}!',
    messageEn: 'May the Festival of Lights fill your home with brightness, harmony and prosperity.',
    messageSw: 'Tamasha hili la taa lijaze nyumba yako mwanga, amani na baraka.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#F59E0B',
    secondaryColor: '#C026D3',
    isBuiltIn: true,
  },
  {
    id: 'chinese_new_year',
    name: 'Chinese New Year',
    theme: 'chinese_new_year',
    enabled: true,
    priority: 84,
    countries: ['GLOBAL'],
    ruleType: 'chinese_new_year',
    daysBefore: 1,
    daysAfter: 2,
    greetingEn: 'Happy Chinese New Year, {name}!',
    greetingSw: 'Heri ya Mwaka Mpya wa Kichina, {name}!',
    messageEn: 'Wishing you good fortune, happiness and prosperity in the Lunar New Year.',
    messageSw: 'Tunakutakia bahati njema, furaha na mafanikio katika Mwaka Mpya wa Mwezi.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#DC2626',
    secondaryColor: '#FBBF24',
    isBuiltIn: true,
  },
  {
    id: 'us_thanksgiving',
    name: 'Thanksgiving',
    theme: 'thanksgiving',
    enabled: true,
    priority: 88,
    countries: ['US'],
    ruleType: 'us_thanksgiving',
    daysBefore: 0,
    daysAfter: 1,
    greetingEn: 'Happy Thanksgiving, {name}!',
    greetingSw: 'Heri ya Thanksgiving, {name}!',
    messageEn: 'Wishing you warmth, gratitude and great cinema shared with the people you love.',
    messageSw: 'Tunakutakia shukrani, upendo na filamu nzuri pamoja na uwapendao.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#EA580C',
    secondaryColor: '#F59E0B',
    isBuiltIn: true,
  },
  {
    id: 'ca_thanksgiving',
    name: 'Thanksgiving (Canada)',
    theme: 'thanksgiving',
    enabled: true,
    priority: 86,
    countries: ['CA'],
    ruleType: 'ca_thanksgiving',
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Thanksgiving, {name}!',
    greetingSw: 'Heri ya Thanksgiving, {name}!',
    messageEn: 'Wishing you a joyful Canadian Thanksgiving filled with warmth and gratitude.',
    messageSw: 'Tunakutakia sikukuu njema ya Thanksgiving yenye furaha na shukrani.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#EA580C',
    secondaryColor: '#F59E0B',
    isBuiltIn: true,
  },
  {
    id: 'valentines',
    name: "Valentine's Day",
    theme: 'valentines',
    enabled: true,
    priority: 72,
    countries: ['GLOBAL'],
    ruleType: 'fixed',
    month: 2,
    day: 14,
    daysBefore: 1,
    daysAfter: 0,
    greetingEn: "Happy Valentine's Day, {name}!",
    greetingSw: 'Heri ya Siku ya Wapendanao, {name}!',
    messageEn: 'May love, warmth and happiness fill your heart today and always.',
    messageSw: 'Upendo, furaha na tabasamu vijaze moyo wako leo na siku zote.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#F41E83',
    secondaryColor: '#E11D48',
    isBuiltIn: true,
  },
  {
    id: 'africa_day',
    name: 'Africa Day',
    theme: 'africa_day',
    enabled: true,
    priority: 76,
    countries: AFRICA_COUNTRIES,
    ruleType: 'fixed',
    month: 5,
    day: 25,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Africa Day, {name}!',
    greetingSw: 'Heri ya Siku ya Afrika, {name}!',
    messageEn: 'One continent, one family — celebrating African cinema, culture and creativity.',
    messageSw: 'Bara moja, familia moja — tukisherehekea sinema, utamaduni na ubunifu wa Afrika.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante Afrika!',
    accentColor: '#22C55E',
    secondaryColor: '#F59E0B',
    isBuiltIn: true,
  },
  {
    id: 'rw_independence',
    name: 'Rwanda Independence Day',
    theme: 'national_day',
    enabled: true,
    priority: 88,
    countries: ['RW'],
    ruleType: 'fixed',
    month: 7,
    day: 1,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Independence Day, Rwanda, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru Rwanda, {name}!',
    messageEn: 'Celebrating Rwanda’s strength, unity and inspiring spirit.',
    messageSw: 'Tunasherehekea nguvu, umoja na ari ya Rwanda.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#00A1DE',
    secondaryColor: '#FAD201',
    isBuiltIn: true,
  },
  {
    id: 'ng_independence',
    name: 'Nigeria Independence Day',
    theme: 'national_day',
    enabled: true,
    priority: 88,
    countries: ['NG'],
    ruleType: 'fixed',
    month: 10,
    day: 1,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Independence Day, Nigeria, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru Nigeria, {name}!',
    messageEn: 'Wishing every viewer in Nigeria a joyful and proud Independence Day.',
    messageSw: 'Tunawatakia watu wa Nigeria sherehe njema za Siku ya Uhuru.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#008751',
    secondaryColor: '#FFFFFF',
    isBuiltIn: true,
  },
  {
    id: 'gh_independence',
    name: 'Ghana Independence Day',
    theme: 'national_day',
    enabled: true,
    priority: 88,
    countries: ['GH'],
    ruleType: 'fixed',
    month: 3,
    day: 6,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Independence Day, Ghana, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru Ghana, {name}!',
    messageEn: 'Celebrating Ghana’s freedom, heritage and cultural brilliance.',
    messageSw: 'Tunasherehekea uhuru, urithi na fahari ya Ghana.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#006B3F',
    secondaryColor: '#FCD116',
    isBuiltIn: true,
  },
  {
    id: 'za_freedom',
    name: 'South Africa Freedom Day',
    theme: 'national_day',
    enabled: true,
    priority: 88,
    countries: ['ZA'],
    ruleType: 'fixed',
    month: 4,
    day: 27,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Freedom Day, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru, {name}!',
    messageEn: 'Celebrating democracy, unity and diverse voices across South Africa.',
    messageSw: 'Tunasherehekea uhuru na umoja wa Afrika Kusini.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#007749',
    secondaryColor: '#FFB81C',
    isBuiltIn: true,
  },
  {
    id: 'us_independence',
    name: 'Independence Day (USA)',
    theme: 'national_day',
    enabled: true,
    priority: 85,
    countries: ['US'],
    ruleType: 'fixed',
    month: 7,
    day: 4,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy 4th of July, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru wa Marekani, {name}!',
    messageEn: 'Enjoy fireworks, summer vibes and blockbuster movies on NeliPlay.',
    messageSw: 'Furahia sikukuu hii na filamu kali kwenye NeliPlay.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#3B82F6',
    secondaryColor: '#EF4444',
    isBuiltIn: true,
  },
  {
    id: 'in_independence',
    name: 'India Independence Day',
    theme: 'national_day',
    enabled: true,
    priority: 88,
    countries: ['IN'],
    ruleType: 'fixed',
    month: 8,
    day: 15,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Independence Day, India, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru India, {name}!',
    messageEn: 'Celebrating India’s pride, heritage and love for cinema.',
    messageSw: 'Tunasherehekea fahari na utamaduni wa India.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#FF9933',
    secondaryColor: '#138808',
    isBuiltIn: true,
  },
  {
    id: 'fr_bastille',
    name: 'Bastille Day',
    theme: 'national_day',
    enabled: true,
    priority: 84,
    countries: ['FR'],
    ruleType: 'fixed',
    month: 7,
    day: 14,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Bonne Fête Nationale, {name}!',
    greetingSw: 'Heri ya Bastille Day, {name}!',
    messageEn: 'Celebrating France’s national day with great cinema on NeliPlay.',
    messageSw: 'Tunasherehekea siku ya taifa la Ufaransa na NeliPlay.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#2563EB',
    secondaryColor: '#DC2626',
    isBuiltIn: true,
  },
  {
    id: 'de_unity',
    name: 'German Unity Day',
    theme: 'national_day',
    enabled: true,
    priority: 84,
    countries: ['DE'],
    ruleType: 'fixed',
    month: 10,
    day: 3,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy German Unity Day, {name}!',
    greetingSw: 'Heri ya Siku ya Umoja wa Ujerumani, {name}!',
    messageEn: 'Celebrating unity and great entertainment together on NeliPlay.',
    messageSw: 'Tunasherehekea umoja na burudani pamoja kwenye NeliPlay.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#DD0000',
    secondaryColor: '#FFCE00',
    isBuiltIn: true,
  },
  {
    id: 'br_independence',
    name: 'Brazil Independence Day',
    theme: 'national_day',
    enabled: true,
    priority: 84,
    countries: ['BR'],
    ruleType: 'fixed',
    month: 9,
    day: 7,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Independence Day, Brazil, {name}!',
    greetingSw: 'Heri ya Siku ya Uhuru Brazil, {name}!',
    messageEn: 'Celebrating Brazil’s vibrant culture and unity.',
    messageSw: 'Tunasherehekea utamaduni na umoja wa Brazil.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#009C3B',
    secondaryColor: '#FFDF00',
    isBuiltIn: true,
  },
  {
    id: 'cn_national',
    name: 'China National Day',
    theme: 'chinese_new_year',
    enabled: true,
    priority: 86,
    countries: ['CN'],
    ruleType: 'fixed',
    month: 10,
    day: 1,
    daysBefore: 0,
    daysAfter: 2,
    greetingEn: 'Happy National Day, {name}!',
    greetingSw: 'Heri ya Siku ya Taifa, {name}!',
    messageEn: 'Wishing you a joyful Golden Week and amazing movies on NeliPlay.',
    messageSw: 'Tunakutakia wiki njema ya mapumziko na filamu bora kwenye NeliPlay.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#DE2910',
    secondaryColor: '#FFDE00',
    isBuiltIn: true,
  },
  {
    id: 'kr_liberation',
    name: 'Liberation Day (Korea)',
    theme: 'national_day',
    enabled: true,
    priority: 85,
    countries: ['KR'],
    ruleType: 'fixed',
    month: 8,
    day: 15,
    daysBefore: 0,
    daysAfter: 0,
    greetingEn: 'Happy Liberation Day, {name}!',
    greetingSw: 'Heri ya Siku ya Ukombozi, {name}!',
    messageEn: 'Celebrating peace, heritage and world-class Korean dramas on NeliPlay.',
    messageSw: 'Tunasherehekea amani na drama bora za Kikorea kwenye NeliPlay.',
    taglineEn: 'Your Home of Swahili Entertainment',
    taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
    ctaEn: 'Thank You!',
    ctaSw: 'Asante!',
    accentColor: '#0047A0',
    secondaryColor: '#CD2E3A',
    isBuiltIn: true,
  },
];

// Verified official Umm al-Qura / lunisolar lookup tables (2024-2035) for exact accuracy
const EID_FITR_DATES: Record<number, string> = {
  2024: '2024-04-10',
  2025: '2025-03-30',
  2026: '2026-03-20',
  2027: '2027-03-09',
  2028: '2028-02-26',
  2029: '2029-02-14',
  2030: '2030-02-04',
  2031: '2031-01-24',
  2032: '2032-01-13',
  2033: '2033-01-02',
  2034: '2034-12-12',
  2035: '2035-12-01',
};

const EID_ADHA_DATES: Record<number, string> = {
  2024: '2024-06-16',
  2025: '2025-06-06',
  2026: '2026-05-27',
  2027: '2027-05-16',
  2028: '2028-05-05',
  2029: '2029-04-24',
  2030: '2030-04-13',
  2031: '2031-04-02',
  2032: '2032-03-22',
  2033: '2033-03-11',
  2034: '2034-02-28',
  2035: '2035-02-17',
};

const CHINESE_NEW_YEAR_DATES: Record<number, string> = {
  2024: '2024-02-10',
  2025: '2025-01-29',
  2026: '2026-02-17',
  2027: '2027-02-06',
  2028: '2028-01-26',
  2029: '2029-02-13',
  2030: '2030-02-03',
  2031: '2031-01-23',
  2032: '2032-02-11',
  2033: '2033-01-31',
  2034: '2034-02-19',
  2035: '2035-02-08',
};

const DIWALI_DATES: Record<number, string> = {
  2024: '2024-11-01',
  2025: '2025-10-20',
  2026: '2026-11-08',
  2027: '2027-10-29',
  2028: '2028-10-17',
  2029: '2029-11-05',
  2030: '2030-10-26',
  2031: '2031-11-14',
  2032: '2032-11-02',
  2033: '2033-10-22',
  2034: '2034-11-10',
  2035: '2035-10-30',
};

export const DEFAULT_CELEBRATIONS_CONFIG: CelebrationsStoreConfig = {
  enabled: true,
  forceOverrideId: null,
  islamicDayOffset: 0,
  customHolidays: [],
  disabledBuiltInIds: [],
  builtInOverrides: {},
  appreciation: {
    enabled: false,
    id: 'neliplay-thank-you-v1',
    titleEn: 'Thank You, {name}!',
    titleSw: 'Asante Sana, {name}!',
    messageEn: 'Thank you for being part of the NeliPlay family. New Swahili & international movies arrive every week.',
    messageSw: 'Asante kwa kuwa sehemu ya familia ya NeliPlay. Filamu mpya za Kiswahili na kimataifa zinaongezwa kila wiki.',
    ctaEn: 'Keep Watching',
    ctaSw: 'Endelea Kutazama',
  },
  updatedAt: Date.now(),
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function parseIsoUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoUtc(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Anonymous Gregorian Computus — exact Easter Sunday date for any year */
export function computeEasterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return toIsoDate(year, month, day);
}

/** US Thanksgiving: 4th Thursday of November */
export function computeUsThanksgiving(year: number): string {
  const nov1 = new Date(Date.UTC(year, 10, 1));
  const dow = nov1.getUTCDay();
  const firstThu = 1 + ((4 - dow + 7) % 7);
  return toIsoDate(year, 11, firstThu + 21);
}

/** Canadian Thanksgiving: 2nd Monday of October */
export function computeCanadaThanksgiving(year: number): string {
  const oct1 = new Date(Date.UTC(year, 9, 1));
  const dow = oct1.getUTCDay();
  const firstMon = 1 + ((1 - dow + 7) % 7);
  return toIsoDate(year, 10, firstMon + 7);
}

/** Fallback Islamic Umm al-Qura lookup via browser Intl API for years outside 2024–2035 */
function resolveIslamicDateFallback(year: number, targetMonth: number, targetDay: number): string | null {
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const start = new Date(Date.UTC(year, 0, 1));
    for (let i = 0; i < 366; i++) {
      const dt = new Date(start.getTime() + i * 86400000);
      if (dt.getUTCFullYear() !== year) break;
      const parts = fmt.formatToParts(dt);
      const im = Number(parts.find((p) => p.type === 'month')?.value || 0);
      const id = Number(parts.find((p) => p.type === 'day')?.value || 0);
      if (im === targetMonth && id === targetDay) {
        return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      }
    }
  } catch {
    // Intl Islamic calendar unsupported
  }
  return null;
}

export function getLocalIsoDate(date: Date, timeZone?: string | null): string {
  const tz = timeZone && timeZone.trim() ? timeZone.trim() : undefined;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: tz,
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fall back to local date
  }
  return toIsoDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function getUserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getMergedCelebrations(config: CelebrationsStoreConfig): CelebrationDefinition[] {
  const disabledSet = new Set(config.disabledBuiltInIds || []);
  const builtIns = BUILT_IN_CELEBRATIONS.map((base) => {
    const override = config.builtInOverrides?.[base.id];
    const merged: CelebrationDefinition = override ? { ...base, ...override, id: base.id, isBuiltIn: true } : { ...base };
    if (disabledSet.has(base.id)) {
      merged.enabled = false;
    }
    return merged;
  });
  const customs = Array.isArray(config.customHolidays) ? config.customHolidays : [];
  return [...builtIns, ...customs];
}

function getOccurrenceForYear(
  def: CelebrationDefinition,
  year: number,
  islamicDayOffset: number
): { eventDate: string; windowStart: string; windowEnd: string } | null {
  let eventDate: string | null = null;
  if (def.ruleType === 'fixed' && def.month && def.day) {
    eventDate = toIsoDate(year, def.month, def.day);
  } else if (def.ruleType === 'date_range' && def.startDate && def.endDate) {
    return {
      eventDate: def.startDate,
      windowStart: def.startDate,
      windowEnd: def.endDate,
    };
  } else if (def.ruleType === 'easter') {
    eventDate = computeEasterSunday(year);
  } else if (def.ruleType === 'us_thanksgiving') {
    eventDate = computeUsThanksgiving(year);
  } else if (def.ruleType === 'ca_thanksgiving') {
    eventDate = computeCanadaThanksgiving(year);
  } else if (def.ruleType === 'eid_fitr') {
    const base = EID_FITR_DATES[year] || resolveIslamicDateFallback(year, 10, 1);
    if (base) eventDate = addDaysIso(base, islamicDayOffset);
  } else if (def.ruleType === 'eid_adha') {
    const base = EID_ADHA_DATES[year] || resolveIslamicDateFallback(year, 12, 10);
    if (base) eventDate = addDaysIso(base, islamicDayOffset);
  } else if (def.ruleType === 'chinese_new_year') {
    eventDate = CHINESE_NEW_YEAR_DATES[year] || null;
  } else if (def.ruleType === 'diwali') {
    eventDate = DIWALI_DATES[year] || null;
  }
  if (!eventDate) return null;
  return {
    eventDate,
    windowStart: addDaysIso(eventDate, -Math.max(0, Number(def.daysBefore || 0))),
    windowEnd: addDaysIso(eventDate, Math.max(0, Number(def.daysAfter || 0))),
  };
}

function matchesCountry(def: CelebrationDefinition, countryCode?: string | null): boolean {
  const list = (def.countries || []).map((c) => c.toUpperCase());
  if (!list.length || list.includes('GLOBAL')) return true;
  if (!countryCode) return false;
  return list.includes(countryCode.toUpperCase());
}

export function resolveActiveCelebrations(params: {
  config: CelebrationsStoreConfig;
  countryCode?: string | null;
  now?: Date;
  timeZone?: string | null;
  simulatedIsoDate?: string | null;
}): {
  localIsoDate: string;
  activeList: ActiveCelebration[];
  primary: ActiveCelebration | null;
} {
  const { config, countryCode, now = new Date(), timeZone, simulatedIsoDate } = params;
  const localIsoDate =
    simulatedIsoDate && /^\d{4}-\d{2}-\d{2}$/.test(simulatedIsoDate)
      ? simulatedIsoDate
      : getLocalIsoDate(now, timeZone);

  if (!config.enabled) {
    return { localIsoDate, activeList: [], primary: null };
  }

  const allDefs = getMergedCelebrations(config);

  if (config.forceOverrideId === 'NONE') {
    return { localIsoDate, activeList: [], primary: null };
  }
  if (config.forceOverrideId) {
    const forced = allDefs.find((d) => d.id === config.forceOverrideId);
    if (forced) {
      const yr = Number(localIsoDate.slice(0, 4)) || now.getFullYear();
      const forcedEntry: ActiveCelebration = {
        ...forced,
        eventKey: `${forced.id}-override-${localIsoDate}`,
        eventDate: localIsoDate,
        windowStart: localIsoDate,
        windowEnd: localIsoDate,
        year: yr,
      };
      return { localIsoDate, activeList: [forcedEntry], primary: forcedEntry };
    }
  }

  const currentYear = Number(localIsoDate.slice(0, 4)) || now.getFullYear();
  const islamicOffset = Math.max(-2, Math.min(2, Number(config.islamicDayOffset || 0)));
  const active: ActiveCelebration[] = [];

  for (const def of allDefs) {
    if (!def.enabled) continue;
    if (!matchesCountry(def, countryCode)) continue;
    const candidateYears = def.ruleType === 'date_range' ? [currentYear] : [currentYear - 1, currentYear, currentYear + 1];
    for (const yr of candidateYears) {
      const occ = getOccurrenceForYear(def, yr, islamicOffset);
      if (!occ) continue;
      if (localIsoDate >= occ.windowStart && localIsoDate <= occ.windowEnd) {
        active.push({
          ...def,
          eventKey: `${def.id}-${occ.eventDate}`,
          eventDate: occ.eventDate,
          windowStart: occ.windowStart,
          windowEnd: occ.windowEnd,
          year: Number(occ.eventDate.slice(0, 4)) || yr,
        });
        break;
      }
    }
  }

  // Sort by: higher priority first, then country-specific beats global on tie, then exact event day first
  active.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const aSpec = a.countries.includes('GLOBAL') ? 0 : 1;
    const bSpec = b.countries.includes('GLOBAL') ? 0 : 1;
    if (bSpec !== aSpec) return bSpec - aSpec;
    const aExact = a.eventDate === localIsoDate ? 1 : 0;
    const bExact = b.eventDate === localIsoDate ? 1 : 0;
    return bExact - aExact;
  });

  return { localIsoDate, activeList: active, primary: active[0] || null };
}

/** Never exposes an email address as a personal name */
export function resolveSafeDisplayName(
  displayName?: string | null,
  email?: string | null
): { name: string; isPersonalized: boolean } {
  const clean = (displayName || '').replace(/[\r\n\t]+/g, ' ').trim();
  const lowerEmail = (email || '').trim().toLowerCase();
  if (!clean || clean.includes('@') || (lowerEmail && clean.toLowerCase() === lowerEmail)) {
    return { name: 'Dear NeliPlay User', isPersonalized: false };
  }
  const safe = clean.slice(0, 40);
  const firstWord = safe.split(/\s+/)[0] || safe;
  return { name: firstWord.length >= 2 ? firstWord : safe, isPersonalized: true };
}

export function formatGreetingText(template: string, name: string): string {
  if (!template) return name;
  return template.replace(/\{name\}/g, name);
}

export function sanitizeExternalAssetUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return undefined;
  }
  return undefined;
}
