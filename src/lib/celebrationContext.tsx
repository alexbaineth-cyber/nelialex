import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { User } from 'firebase/auth';
import {
  ActiveCelebration,
  CelebrationThemeKey,
  CelebrationsStoreConfig,
  COUNTRY_LOOKUP,
  DEFAULT_CELEBRATIONS_CONFIG,
  formatGreetingText,
  getUserTimezone,
  resolveActiveCelebrations,
  resolveSafeDisplayName,
  sanitizeExternalAssetUrl,
} from './celebrations';
import { LanguageCode, UserPreferences } from '../types/media';

const CONFIG_CACHE_KEY = 'neliplay_celebrations_cache_v1';
const VISITOR_ID_KEY = 'neliplay_visitor_id_v1';
const WELCOME_STATE_KEY = 'neliplay_welcome_state_v1';
const SIM_STORAGE_KEY = 'neliplay_celebration_sim_v1';

export type CelebrationPopupKind =
  | 'first_time_visitor'
  | 'new_account'
  | 'holiday_greeting'
  | 'appreciation';

export interface ActiveCelebrationPopup {
  kind: CelebrationPopupKind;
  eventKey: string;
  theme: CelebrationThemeKey | 'welcome';
  title: string;
  message: string;
  tagline: string;
  ctaLabel: string;
  accentColor: string;
  secondaryColor: string;
  celebration?: ActiveCelebration | null;
  countryLabel?: string | null;
  isSimulated?: boolean;
}

export interface CelebrationSimulationState {
  countryCode: string;
  isoDate: string;
  timeZone: string;
  displayName: string;
  popupScenario: 'auto' | CelebrationPopupKind | 'none';
}

interface LocalWelcomeState {
  visitorId: string;
  firstVisitWelcomeShown: boolean;
  accountWelcomeShownUids: string[];
  dismissedHolidays: string[];
}

function createVisitorId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `npv_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    }
  } catch {
    // Fallback below
  }
  return `npv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function readLocalWelcomeState(): LocalWelcomeState {
  try {
    const raw = window.localStorage.getItem(WELCOME_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalWelcomeState>;
      const visitorId =
        typeof parsed.visitorId === 'string' && parsed.visitorId.trim()
          ? parsed.visitorId.trim()
          : window.localStorage.getItem(VISITOR_ID_KEY) || createVisitorId();
      return {
        visitorId,
        firstVisitWelcomeShown: Boolean(parsed.firstVisitWelcomeShown),
        accountWelcomeShownUids: Array.isArray(parsed.accountWelcomeShownUids)
          ? parsed.accountWelcomeShownUids.filter((x) => typeof x === 'string').slice(-20)
          : [],
        dismissedHolidays: Array.isArray(parsed.dismissedHolidays)
          ? parsed.dismissedHolidays.filter((x) => typeof x === 'string').slice(-40)
          : [],
      };
    }
  } catch {
    // Ignore storage read failure
  }
  const freshId = (() => {
    try {
      return window.localStorage.getItem(VISITOR_ID_KEY) || createVisitorId();
    } catch {
      return createVisitorId();
    }
  })();
  try {
    window.localStorage.setItem(VISITOR_ID_KEY, freshId);
  } catch {
    // Ignore
  }
  return {
    visitorId: freshId,
    firstVisitWelcomeShown: false,
    accountWelcomeShownUids: [],
    dismissedHolidays: [],
  };
}

function writeLocalWelcomeState(state: LocalWelcomeState): void {
  try {
    window.localStorage.setItem(VISITOR_ID_KEY, state.visitorId);
    window.localStorage.setItem(WELCOME_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota failure
  }
}

function readCachedConfig(): CelebrationsStoreConfig {
  try {
    const raw = window.localStorage.getItem(CONFIG_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CelebrationsStoreConfig;
      if (parsed && typeof parsed.enabled === 'boolean' && Array.isArray(parsed.customHolidays)) {
        return parsed;
      }
    }
  } catch {
    // Ignore
  }
  return DEFAULT_CELEBRATIONS_CONFIG;
}

function writeCachedConfig(config: CelebrationsStoreConfig): void {
  try {
    window.localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(config));
  } catch {
    // Ignore
  }
}

function readStoredSimulation(): CelebrationSimulationState | null {
  try {
    const raw = window.sessionStorage.getItem(SIM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CelebrationSimulationState>;
    if (parsed && typeof parsed.countryCode === 'string' && typeof parsed.isoDate === 'string') {
      return {
        countryCode: parsed.countryCode.toUpperCase(),
        isoDate: parsed.isoDate,
        timeZone: parsed.timeZone || getUserTimezone(),
        displayName: parsed.displayName || '',
        popupScenario: parsed.popupScenario || 'auto',
      };
    }
  } catch {
    // Ignore
  }
  return null;
}

function inferCountryFromLocale(): string | null {
  try {
    const locales = [...(navigator.languages || []), navigator.language].filter(Boolean);
    for (const loc of locales) {
      const match = /[-_]([A-Za-z]{2})$/.exec(loc);
      if (match) {
        const code = match[1].toUpperCase();
        if (COUNTRY_LOOKUP[code]) return code;
      }
    }
  } catch {
    // Ignore
  }
  return null;
}

function isNewlyCreatedAccount(user: User | null): boolean {
  if (!user?.metadata?.creationTime) return false;
  const created = Date.parse(user.metadata.creationTime);
  if (!Number.isFinite(created)) return false;
  const lastSignIn = user.metadata.lastSignInTime ? Date.parse(user.metadata.lastSignInTime) : created;
  const ageMs = Date.now() - created;
  const deltaMs = Math.abs(lastSignIn - created);
  // Treat account as "newly registered" if created within 15 minutes and creation ≈ first sign-in
  return ageMs <= 15 * 60 * 1000 && deltaMs <= 10 * 60 * 1000;
}

function resolveCountryLabel(code?: string | null): string | null {
  if (!code) return null;
  const found = COUNTRY_LOOKUP[code.toUpperCase()];
  return found ? `${found.flag} ${found.name}` : code.toUpperCase();
}

export interface CelebrationContextValue {
  config: CelebrationsStoreConfig;
  activeCelebration: ActiveCelebration | null;
  activeList: ActiveCelebration[];
  localIsoDate: string;
  effectiveCountryCode: string | null;
  effectiveCountryName: string | null;
  effectiveTimezone: string;
  displayName: string;
  isPersonalized: boolean;
  festiveEnabled: boolean;
  isPlaybackActive: boolean;
  reducedMotion: boolean;
  bannerDismissed: boolean;
  dismissBanner: () => void;
  activePopup: ActiveCelebrationPopup | null;
  reopenHolidayPopup: () => void;
  dismissPopup: (eventKey?: string) => void;
  disableFestiveFromPopup: () => void;
  showSimulatedPopup: (scenario?: CelebrationPopupKind) => void;
  simulation: CelebrationSimulationState | null;
  setSimulation: (sim: CelebrationSimulationState | null) => void;
  reloadConfig: () => Promise<void>;
  updateConfigLocally: (next: CelebrationsStoreConfig) => void;
}

const CelebrationContext = createContext<CelebrationContextValue>({
  config: DEFAULT_CELEBRATIONS_CONFIG,
  activeCelebration: null,
  activeList: [],
  localIsoDate: '',
  effectiveCountryCode: null,
  effectiveCountryName: null,
  effectiveTimezone: 'UTC',
  displayName: 'Dear NeliPlay User',
  isPersonalized: false,
  festiveEnabled: true,
  isPlaybackActive: false,
  reducedMotion: false,
  bannerDismissed: false,
  dismissBanner: () => {},
  activePopup: null,
  reopenHolidayPopup: () => {},
  dismissPopup: () => {},
  disableFestiveFromPopup: () => {},
  showSimulatedPopup: () => {},
  simulation: null,
  setSimulation: () => {},
  reloadConfig: async () => {},
  updateConfigLocally: () => {},
});

interface CelebrationProviderProps {
  children: React.ReactNode;
  user: User | null;
  authResolved: boolean;
  detectedCountryCode: string | null;
  detectedCountryName: string | null;
  language: LanguageCode;
  preferences: UserPreferences;
  onUpdatePreferences: (prefs: UserPreferences) => void;
  isPlaybackActive: boolean;
  suppressPopups?: boolean;
}

export const CelebrationProvider: React.FC<CelebrationProviderProps> = ({
  children,
  user,
  authResolved,
  detectedCountryCode,
  detectedCountryName,
  language,
  preferences,
  onUpdatePreferences,
  isPlaybackActive,
  suppressPopups = false,
}) => {
  const [config, setConfig] = useState<CelebrationsStoreConfig>(() => readCachedConfig());
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [welcomeState, setWelcomeState] = useState<LocalWelcomeState>(() => readLocalWelcomeState());
  const [simulation, setSimulationState] = useState<CelebrationSimulationState | null>(() =>
    readStoredSimulation()
  );
  const [manualPopup, setManualPopup] = useState<ActiveCelebrationPopup | null>(null);
  const [dismissedBannerKeys, setDismissedBannerKeys] = useState<Set<string>>(() => new Set());
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [delayReady, setDelayReady] = useState<boolean>(false);
  const prefRef = useRef(preferences);
  prefRef.current = preferences;
  const userRef = useRef(user);
  userRef.current = user;

  // Respect prefers-reduced-motion
  useEffect(() => {
    try {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      setReducedMotion(mq.matches);
      const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
      mq.addEventListener?.('change', onChange);
      return () => mq.removeEventListener?.('change', onChange);
    } catch {
      return undefined;
    }
  }, []);

  // Gentle delay before surfacing first welcome/holiday popup so page paints cleanly first
  useEffect(() => {
    const id = window.setTimeout(() => setDelayReady(true), 1400);
    return () => window.clearTimeout(id);
  }, []);

  // Persist simulation state in sessionStorage (admin live preview)
  const setSimulation = useCallback((sim: CelebrationSimulationState | null) => {
    setSimulationState(sim);
    setManualPopup(null);
    try {
      if (sim) {
        window.sessionStorage.setItem(SIM_STORAGE_KEY, JSON.stringify(sim));
      } else {
        window.sessionStorage.removeItem(SIM_STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
  }, []);

  // Fetch celebration config from backend & cache offline
  const reloadConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/celebrations', { cache: 'no-store' });
      if (!res.ok) return;
      const payload = (await res.json()) as CelebrationsStoreConfig;
      if (payload && typeof payload.enabled === 'boolean' && Array.isArray(payload.customHolidays)) {
        setConfig(payload);
        writeCachedConfig(payload);
      }
    } catch {
      // Stay cleanly on cached / default config when offline
    }
  }, []);

  const updateConfigLocally = useCallback((next: CelebrationsStoreConfig) => {
    setConfig(next);
    writeCachedConfig(next);
  }, []);

  useEffect(() => {
    reloadConfig();
    const onOnline = () => {
      reloadConfig();
      setNowTick(Date.now());
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowTick(Date.now());
      }
    };
    // Midnight & expiration re-evaluation every 60 seconds
    const interval = window.setInterval(() => setNowTick(Date.now()), 60_000);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reloadConfig]);

  // Separate country detection from timezone!
  // Priority: Admin simulation -> User confirmed preference -> Server geo-language -> Browser locale
  const effectiveCountryCode = useMemo(() => {
    if (simulation?.countryCode) return simulation.countryCode.toUpperCase();
    if (preferences.countryConfirmed && preferences.countryCode) {
      return preferences.countryCode.toUpperCase();
    }
    if (detectedCountryCode && /^[A-Za-z]{2}$/.test(detectedCountryCode)) {
      return detectedCountryCode.toUpperCase();
    }
    return inferCountryFromLocale();
  }, [simulation?.countryCode, preferences.countryConfirmed, preferences.countryCode, detectedCountryCode]);

  const effectiveCountryName = useMemo(() => {
    if (effectiveCountryCode && COUNTRY_LOOKUP[effectiveCountryCode]) {
      return COUNTRY_LOOKUP[effectiveCountryCode].name;
    }
    if (!simulation && detectedCountryName) return detectedCountryName;
    return effectiveCountryCode;
  }, [effectiveCountryCode, detectedCountryName, simulation]);

  // Local timezone is used ONLY for local date / midnight timing
  const effectiveTimezone = useMemo(() => {
    if (simulation?.timeZone) return simulation.timeZone;
    return getUserTimezone();
  }, [simulation?.timeZone]);

  // Personalized name resolution — never displays an email address
  const { name: displayName, isPersonalized } = useMemo(() => {
    if (simulation) {
      return resolveSafeDisplayName(simulation.displayName, null);
    }
    return resolveSafeDisplayName(user?.displayName, user?.email);
  }, [simulation, user?.displayName, user?.email]);

  const festiveEnabled = preferences.festiveThemeEnabled !== false;

  // Evaluate active celebration(s) using local timezone & country
  const { localIsoDate, activeList, primary: resolvedPrimary } = useMemo(() => {
    return resolveActiveCelebrations({
      config,
      countryCode: effectiveCountryCode,
      now: new Date(nowTick),
      timeZone: effectiveTimezone,
      simulatedIsoDate: simulation?.isoDate || null,
    });
  }, [config, effectiveCountryCode, nowTick, effectiveTimezone, simulation?.isoDate]);

  const activeCelebration = festiveEnabled || simulation ? resolvedPrimary : null;

  // Apply CSS custom properties & data attribute cleanly, restoring originals when ended
  useEffect(() => {
    const root = document.documentElement;
    if (activeCelebration) {
      root.dataset.celebrationTheme = activeCelebration.theme;
      root.style.setProperty('--neli-celebration-accent', activeCelebration.accentColor || '#F41E83');
      root.style.setProperty('--neli-celebration-secondary', activeCelebration.secondaryColor || '#F59E0B');
    } else {
      delete root.dataset.celebrationTheme;
      root.style.removeProperty('--neli-celebration-accent');
      root.style.removeProperty('--neli-celebration-secondary');
    }
    return () => {
      delete root.dataset.celebrationTheme;
      root.style.removeProperty('--neli-celebration-accent');
      root.style.removeProperty('--neli-celebration-secondary');
    };
  }, [activeCelebration]);

  // Merge local + cloud dismissed holiday keys
  const dismissedHolidaySet = useMemo(() => {
    const set = new Set<string>(welcomeState.dismissedHolidays || []);
    if (Array.isArray(preferences.dismissedHolidays)) {
      for (const k of preferences.dismissedHolidays) {
        if (typeof k === 'string') set.add(k);
      }
    }
    return set;
  }, [welcomeState.dismissedHolidays, preferences.dismissedHolidays]);

  // Sync returning authenticated users so clearing localStorage doesn't repeatedly treat them as new
  useEffect(() => {
    if (!user || !authResolved) return;
    const isNew = isNewlyCreatedAccount(user);
    if (!isNew && !preferences.welcomeShown) {
      // Returning user — silently mark welcome as seen in local state so we don't re-greet as first-time visitor
      setWelcomeState((prev) => {
        if (prev.firstVisitWelcomeShown && prev.accountWelcomeShownUids.includes(user.uid)) {
          return prev;
        }
        const next: LocalWelcomeState = {
          ...prev,
          firstVisitWelcomeShown: true,
          accountWelcomeShownUids: prev.accountWelcomeShownUids.includes(user.uid)
            ? prev.accountWelcomeShownUids
            : [...prev.accountWelcomeShownUids, user.uid].slice(-20),
        };
        writeLocalWelcomeState(next);
        return next;
      });
    }
  }, [user, authResolved, preferences.welcomeShown]);

  // Helper to construct localized popup payloads
  const buildPopup = useCallback(
    (kind: CelebrationPopupKind, isSimulated = false): ActiveCelebrationPopup | null => {
      const isSw = language === 'sw';
      const countryLabel = resolveCountryLabel(effectiveCountryCode);

      if (kind === 'first_time_visitor') {
        return {
          kind: 'first_time_visitor',
          eventKey: 'welcome-first-visit',
          theme: 'welcome',
          title: isSw ? 'Karibu NeliPlay!' : 'Welcome to NeliPlay!',
          message: isSw
            ? 'Gundua filamu kali, tamthilia, anime na chaneli za moja kwa moja. Furahia safari yako ya burudani nasi.'
            : 'Discover amazing entertainment and enjoy your journey with us — movies, series, anime and live TV in one place.',
          tagline: isSw ? 'Nyumbani Kwako kwa Burudani ya Kiswahili' : 'Your Home of Swahili Entertainment',
          ctaLabel: isSw ? 'Anza Kutazama' : 'Start Exploring',
          accentColor: '#F41E83',
          secondaryColor: '#0099FF',
          countryLabel,
          isSimulated,
        };
      }

      if (kind === 'new_account') {
        const uid = userRef.current?.uid || 'preview';
        return {
          kind: 'new_account',
          eventKey: `welcome-account-${uid}`,
          theme: 'welcome',
          title: isSw
            ? formatGreetingText('Karibu NeliPlay, {name}!', displayName)
            : formatGreetingText('Welcome to NeliPlay, {name}!', displayName),
          message: isSw
            ? 'Tunafurahi kukuona hapa. Orodha yako, historia na mapendeleo yatasawazishwa kwenye vifaa vyako vyote.'
            : "We're excited to have you here. Your entertainment journey starts now, synced across your devices.",
          tagline: isSw ? 'Nyumbani Kwako kwa Burudani ya Kiswahili' : 'Your Home of Swahili Entertainment',
          ctaLabel: isSw ? 'Karibu Sana' : "Let's Watch!",
          accentColor: '#F41E83',
          secondaryColor: '#7C1FFF',
          countryLabel,
          isSimulated,
        };
      }

      if (kind === 'holiday_greeting' && activeCelebration) {
        const titleTpl = isSw ? activeCelebration.greetingSw : activeCelebration.greetingEn;
        const msg = isSw ? activeCelebration.messageSw : activeCelebration.messageEn;
        const tagline = isSw ? activeCelebration.taglineSw : activeCelebration.taglineEn;
        const ctaLabel = isSw ? activeCelebration.ctaSw : activeCelebration.ctaEn;
        return {
          kind: 'holiday_greeting',
          eventKey: activeCelebration.eventKey,
          theme: activeCelebration.theme,
          title: formatGreetingText(titleTpl || activeCelebration.name, displayName),
          message: msg || activeCelebration.messageEn,
          tagline: tagline || 'Your Home of Swahili Entertainment',
          ctaLabel: ctaLabel || 'Thank You!',
          accentColor: activeCelebration.accentColor || '#F41E83',
          secondaryColor: activeCelebration.secondaryColor || '#F59E0B',
          celebration: {
            ...activeCelebration,
            customLogoUrl: sanitizeExternalAssetUrl(activeCelebration.customLogoUrl),
            customBackgroundUrl: sanitizeExternalAssetUrl(activeCelebration.customBackgroundUrl),
          },
          countryLabel,
          isSimulated,
        };
      }

      if (kind === 'appreciation') {
        const appMsg = config.appreciation;
        if (!isSimulated && !appMsg.enabled) return null;
        return {
          kind: 'appreciation',
          eventKey: `appreciation-${appMsg.id || 'default'}`,
          theme: 'appreciation',
          title: formatGreetingText(isSw ? appMsg.titleSw : appMsg.titleEn, displayName),
          message: isSw ? appMsg.messageSw : appMsg.messageEn,
          tagline: isSw ? 'Nyumbani Kwako kwa Burudani ya Kiswahili' : 'Your Home of Swahili Entertainment',
          ctaLabel: (isSw ? appMsg.ctaSw : appMsg.ctaEn) || 'Thank You!',
          accentColor: '#A855F7',
          secondaryColor: '#F41E83',
          countryLabel,
          isSimulated,
        };
      }

      return null;
    },
    [language, effectiveCountryCode, displayName, activeCelebration, config.appreciation]
  );

  // Automatic Priority Manager:
  // 1. First-time visitor / Newly registered account
  // 2. Holiday greeting (if active & not dismissed)
  // 3. Special appreciation message (if enabled & not dismissed)
  // Never shown concurrently; never interrupts active playback or splash screen.
  const automaticPopup = useMemo<ActiveCelebrationPopup | null>(() => {
    if (suppressPopups || isPlaybackActive || !delayReady || !authResolved) return null;
    if (simulation) {
      if (simulation.popupScenario === 'none') return null;
      if (simulation.popupScenario !== 'auto') {
        return buildPopup(simulation.popupScenario, true);
      }
      if (activeCelebration) {
        return buildPopup('holiday_greeting', true);
      }
      return null;
    }

    // Priority 1a: Newly registered user account
    if (user) {
      const seenCloud = Boolean(preferences.accountWelcomeShown);
      const seenLocal = welcomeState.accountWelcomeShownUids.includes(user.uid);
      if (isNewlyCreatedAccount(user) && !seenCloud && !seenLocal) {
        return buildPopup('new_account');
      }
    }

    // Priority 1b: First-time anonymous visitor (never force login)
    if (!user && !welcomeState.firstVisitWelcomeShown && !preferences.welcomeShown) {
      return buildPopup('first_time_visitor');
    }

    // Priority 2: Active Holiday Greeting
    if (festiveEnabled && activeCelebration && !dismissedHolidaySet.has(activeCelebration.eventKey)) {
      return buildPopup('holiday_greeting');
    }

    // Priority 3: Special Appreciation Message
    if (
      festiveEnabled &&
      config.appreciation.enabled &&
      !dismissedHolidaySet.has(`appreciation-${config.appreciation.id || 'default'}`)
    ) {
      return buildPopup('appreciation');
    }

    return null;
  }, [
    suppressPopups,
    isPlaybackActive,
    delayReady,
    authResolved,
    simulation,
    user,
    preferences.accountWelcomeShown,
    preferences.welcomeShown,
    welcomeState.accountWelcomeShownUids,
    welcomeState.firstVisitWelcomeShown,
    festiveEnabled,
    activeCelebration,
    dismissedHolidaySet,
    config.appreciation,
    buildPopup,
  ]);

  const activePopup = manualPopup || automaticPopup;

  const dismissPopup = useCallback(
    (eventKeyOverride?: string) => {
      if (manualPopup) {
        const key = eventKeyOverride || manualPopup.eventKey;
        const wasSimulated = manualPopup.isSimulated;
        setManualPopup(null);
        if (wasSimulated) return;
        if (key && key !== 'welcome-first-visit' && !key.startsWith('welcome-account-')) {
          setWelcomeState((prev) => {
            const merged = Array.from(new Set([...prev.dismissedHolidays, key])).slice(-40);
            const next = { ...prev, dismissedHolidays: merged };
            writeLocalWelcomeState(next);
            return next;
          });
        }
        return;
      }

      const target = automaticPopup;
      if (!target) return;

      if (target.isSimulated) {
        setSimulationState((prev) => (prev ? { ...prev, popupScenario: 'none' } : null));
        return;
      }

      if (target.kind === 'first_time_visitor') {
        setWelcomeState((prev) => {
          const next = { ...prev, firstVisitWelcomeShown: true };
          writeLocalWelcomeState(next);
          return next;
        });
        if (userRef.current) {
          onUpdatePreferences({ ...prefRef.current, welcomeShown: true });
        }
        return;
      }

      if (target.kind === 'new_account') {
        const uid = userRef.current?.uid;
        setWelcomeState((prev) => {
          const next: LocalWelcomeState = {
            ...prev,
            firstVisitWelcomeShown: true,
            accountWelcomeShownUids: uid
              ? Array.from(new Set([...prev.accountWelcomeShownUids, uid])).slice(-20)
              : prev.accountWelcomeShownUids,
          };
          writeLocalWelcomeState(next);
          return next;
        });
        onUpdatePreferences({
          ...prefRef.current,
          welcomeShown: true,
          accountWelcomeShown: true,
        });
        return;
      }

      const key = eventKeyOverride || target.eventKey;
      setWelcomeState((prev) => {
        const merged = Array.from(new Set([...prev.dismissedHolidays, key])).slice(-40);
        const next = { ...prev, dismissedHolidays: merged };
        writeLocalWelcomeState(next);
        return next;
      });
      if (userRef.current) {
        const cloudKeys = Array.from(
          new Set([...(prefRef.current.dismissedHolidays || []), key])
        ).slice(-20);
        onUpdatePreferences({ ...prefRef.current, dismissedHolidays: cloudKeys });
      }
    },
    [manualPopup, automaticPopup, onUpdatePreferences]
  );

  const reopenHolidayPopup = useCallback(() => {
    const popup = buildPopup('holiday_greeting', Boolean(simulation));
    if (popup) setManualPopup(popup);
  }, [buildPopup, simulation]);

  const showSimulatedPopup = useCallback(
    (scenario?: CelebrationPopupKind) => {
      const targetScenario: CelebrationPopupKind =
        scenario ||
        (simulation?.popupScenario && simulation.popupScenario !== 'auto' && simulation.popupScenario !== 'none'
          ? simulation.popupScenario
          : activeCelebration
          ? 'holiday_greeting'
          : 'first_time_visitor');
      const popup = buildPopup(targetScenario, true);
      if (popup) setManualPopup(popup);
    },
    [buildPopup, simulation?.popupScenario, activeCelebration]
  );

  const disableFestiveFromPopup = useCallback(() => {
    setManualPopup(null);
    onUpdatePreferences({ ...prefRef.current, festiveThemeEnabled: false });
  }, [onUpdatePreferences]);

  const dismissBanner = useCallback(() => {
    if (!activeCelebration) return;
    setDismissedBannerKeys((prev) => {
      const next = new Set(prev);
      next.add(activeCelebration.eventKey);
      return next;
    });
  }, [activeCelebration]);

  const bannerDismissed = activeCelebration ? dismissedBannerKeys.has(activeCelebration.eventKey) : true;

  const value = useMemo<CelebrationContextValue>(
    () => ({
      config,
      activeCelebration,
      activeList,
      localIsoDate,
      effectiveCountryCode,
      effectiveCountryName,
      effectiveTimezone,
      displayName,
      isPersonalized,
      festiveEnabled,
      isPlaybackActive,
      reducedMotion,
      bannerDismissed,
      dismissBanner,
      activePopup,
      reopenHolidayPopup,
      dismissPopup,
      disableFestiveFromPopup,
      showSimulatedPopup,
      simulation,
      setSimulation,
      reloadConfig,
      updateConfigLocally,
    }),
    [
      config,
      activeCelebration,
      activeList,
      localIsoDate,
      effectiveCountryCode,
      effectiveCountryName,
      effectiveTimezone,
      displayName,
      isPersonalized,
      festiveEnabled,
      isPlaybackActive,
      reducedMotion,
      bannerDismissed,
      dismissBanner,
      activePopup,
      reopenHolidayPopup,
      dismissPopup,
      disableFestiveFromPopup,
      showSimulatedPopup,
      simulation,
      setSimulation,
      reloadConfig,
      updateConfigLocally,
    ]
  );

  return <CelebrationContext.Provider value={value}>{children}</CelebrationContext.Provider>;
};

export function useCelebration(): CelebrationContextValue {
  return useContext(CelebrationContext);
}
