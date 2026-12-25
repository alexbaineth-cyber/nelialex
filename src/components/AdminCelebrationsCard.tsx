import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FlaskConical,
  PartyPopper,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  BUILT_IN_CELEBRATIONS,
  CelebrationDefinition,
  CelebrationThemeKey,
  CelebrationsStoreConfig,
  COUNTRY_OPTIONS,
  DEFAULT_CELEBRATIONS_CONFIG,
  HolidayRuleType,
  computeEasterSunday,
  computeUsThanksgiving,
  getMergedCelebrations,
  resolveActiveCelebrations,
  resolveSafeDisplayName,
} from '../lib/celebrations';
import { CelebrationPopupKind, useCelebration } from '../lib/celebrationContext';
import { NeliLogoMark } from './BrandMark';

const THEME_OPTIONS: { value: CelebrationThemeKey; label: string }[] = [
  { value: 'christmas', label: 'Christmas' },
  { value: 'new_year', label: 'New Year' },
  { value: 'eid_fitr', label: 'Eid al-Fitr' },
  { value: 'eid_adha', label: 'Eid al-Adha' },
  { value: 'easter', label: 'Easter' },
  { value: 'valentines', label: "Valentine's Day" },
  { value: 'tz_independence', label: 'Tanzania Independence' },
  { value: 'tz_union', label: 'Tanzania Union' },
  { value: 'ke_madaraka', label: 'Kenya Madaraka' },
  { value: 'ke_jamhuri', label: 'Kenya Jamhuri' },
  { value: 'ug_independence', label: 'Uganda Independence' },
  { value: 'diwali', label: 'Diwali' },
  { value: 'chinese_new_year', label: 'Chinese New Year' },
  { value: 'thanksgiving', label: 'Thanksgiving' },
  { value: 'africa_day', label: 'Africa Day' },
  { value: 'national_day', label: 'National Day' },
  { value: 'appreciation', label: 'Appreciation / Thank You' },
];

const SIM_PRESETS: { label: string; countryCode: string; isoDate: string; timeZone: string }[] = [
  { label: 'TZ Christmas', countryCode: 'TZ', isoDate: '2026-12-25', timeZone: 'Africa/Dar_es_Salaam' },
  { label: 'TZ Independence', countryCode: 'TZ', isoDate: '2026-12-09', timeZone: 'Africa/Dar_es_Salaam' },
  { label: 'KE Madaraka', countryCode: 'KE', isoDate: '2026-06-01', timeZone: 'Africa/Nairobi' },
  { label: 'UG Independence', countryCode: 'UG', isoDate: '2026-10-09', timeZone: 'Africa/Kampala' },
  { label: 'US Thanksgiving', countryCode: 'US', isoDate: computeUsThanksgiving(2026), timeZone: 'America/New_York' },
  { label: 'Eid al-Fitr', countryCode: 'TZ', isoDate: '2026-03-20', timeZone: 'Africa/Dar_es_Salaam' },
  { label: 'Eid al-Adha', countryCode: 'SA', isoDate: '2026-05-27', timeZone: 'Asia/Riyadh' },
  { label: 'Easter', countryCode: 'GB', isoDate: computeEasterSunday(2026), timeZone: 'Europe/London' },
  { label: 'New Year', countryCode: 'TZ', isoDate: '2027-01-01', timeZone: 'Africa/Dar_es_Salaam' },
  { label: 'Diwali (IN)', countryCode: 'IN', isoDate: '2026-11-08', timeZone: 'Asia/Kolkata' },
  { label: 'Chinese New Year', countryCode: 'CN', isoDate: '2026-02-17', timeZone: 'Asia/Shanghai' },
  { label: "Valentine's", countryCode: 'TZ', isoDate: '2026-02-14', timeZone: 'Africa/Dar_es_Salaam' },
  { label: 'Normal Day (Restore)', countryCode: 'TZ', isoDate: '2026-07-15', timeZone: 'Africa/Dar_es_Salaam' },
];

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

function runCelebrationSelfTests(config: CelebrationsStoreConfig): TestResult[] {
  const results: TestResult[] = [];
  const baseCfg: CelebrationsStoreConfig = {
    ...DEFAULT_CELEBRATIONS_CONFIG,
    enabled: true,
    forceOverrideId: null,
    islamicDayOffset: config.islamicDayOffset || 0,
  };

  const check = (name: string, passed: boolean, detail: string) => {
    results.push({ name, passed, detail });
  };

  // Naming & privacy
  const n1 = resolveSafeDisplayName('Baynith Alex', 'alexbaineth@gmail.com');
  check('Real Google display name', n1.name === 'Baynith' && n1.isPersonalized, `Got "${n1.name}"`);
  const n2 = resolveSafeDisplayName('', 'alexbaineth@gmail.com');
  check('Missing display name fallback', n2.name === 'Dear NeliPlay User' && !n2.isPersonalized, `Got "${n2.name}"`);
  const n3 = resolveSafeDisplayName('alexbaineth@gmail.com', 'alexbaineth@gmail.com');
  check('Email never shown as name', n3.name === 'Dear NeliPlay User' && !n3.isPersonalized, `Got "${n3.name}"`);

  // Required country & holiday dates
  const tzXmas = resolveActiveCelebrations({ config: baseCfg, countryCode: 'TZ', simulatedIsoDate: '2026-12-25' });
  check('TZ Christmas (Dec 25)', tzXmas.primary?.id === 'christmas', tzXmas.primary?.name || 'None');

  const tzUhuru = resolveActiveCelebrations({ config: baseCfg, countryCode: 'TZ', simulatedIsoDate: '2026-12-09' });
  check('TZ Independence (Dec 9)', tzUhuru.primary?.id === 'tz_independence', tzUhuru.primary?.name || 'None');

  const keMadaraka = resolveActiveCelebrations({ config: baseCfg, countryCode: 'KE', simulatedIsoDate: '2026-06-01' });
  check('KE Madaraka (Jun 1)', keMadaraka.primary?.id === 'ke_madaraka', keMadaraka.primary?.name || 'None');

  const keShouldNotShowTz = resolveActiveCelebrations({ config: baseCfg, countryCode: 'KE', simulatedIsoDate: '2026-12-09' });
  check('TZ holiday hidden in KE', keShouldNotShowTz.primary?.id !== 'tz_independence', keShouldNotShowTz.primary?.name || 'None (OK)');

  const ugUhuru = resolveActiveCelebrations({ config: baseCfg, countryCode: 'UG', simulatedIsoDate: '2026-10-09' });
  check('UG Independence (Oct 9)', ugUhuru.primary?.id === 'ug_independence', ugUhuru.primary?.name || 'None');

  const usThanks = resolveActiveCelebrations({ config: baseCfg, countryCode: 'US', simulatedIsoDate: computeUsThanksgiving(2026) });
  check('US Thanksgiving (4th Thu Nov)', usThanks.primary?.id === 'us_thanksgiving', usThanks.primary?.name || 'None');

  const eidFitr = resolveActiveCelebrations({ config: { ...baseCfg, islamicDayOffset: 0 }, countryCode: 'TZ', simulatedIsoDate: '2026-03-20' });
  check('Eid al-Fitr (2026 lunar)', eidFitr.primary?.id === 'eid_fitr', eidFitr.primary?.name || 'None');

  const eidAdha = resolveActiveCelebrations({ config: { ...baseCfg, islamicDayOffset: 0 }, countryCode: 'SA', simulatedIsoDate: '2026-05-27' });
  check('Eid al-Adha (2026 lunar)', eidAdha.primary?.id === 'eid_adha', eidAdha.primary?.name || 'None');

  const easterDate = computeEasterSunday(2026);
  const easter = resolveActiveCelebrations({ config: baseCfg, countryCode: 'GB', simulatedIsoDate: easterDate });
  check(`Easter (${easterDate})`, easter.primary?.id === 'easter', easter.primary?.name || 'None');

  const newYear = resolveActiveCelebrations({ config: baseCfg, countryCode: 'TZ', simulatedIsoDate: '2027-01-01' });
  check('New Year (Jan 1)', newYear.primary?.id === 'new_year', newYear.primary?.name || 'None');

  // Country vs Timezone separation: TZ user traveling in New York timezone still gets TZ Independence Day!
  const tzInNy = resolveActiveCelebrations({
    config: baseCfg,
    countryCode: 'TZ',
    timeZone: 'America/New_York',
    simulatedIsoDate: '2026-12-09',
  });
  check('Country != Timezone separation', tzInNy.primary?.id === 'tz_independence', tzInNy.primary?.name || 'None');

  // Expiration & restoration back to original NeliPlay branding
  const normalDay = resolveActiveCelebrations({ config: baseCfg, countryCode: 'TZ', simulatedIsoDate: '2026-07-15' });
  check('Auto restore on normal day', normalDay.primary === null, normalDay.primary ? normalDay.primary.name : 'Original NeliPlay');

  // Overlapping holiday priority ordering
  const overlapCfg: CelebrationsStoreConfig = {
    ...baseCfg,
    customHolidays: [
      {
        ...BUILT_IN_CELEBRATIONS[0],
        id: 'test-high-priority',
        name: 'Special Launch Day',
        theme: 'appreciation',
        priority: 150,
        countries: ['TZ'],
        ruleType: 'fixed',
        month: 12,
        day: 25,
        daysBefore: 0,
        daysAfter: 0,
        isBuiltIn: false,
      },
    ],
  };
  const overlap = resolveActiveCelebrations({ config: overlapCfg, countryCode: 'TZ', simulatedIsoDate: '2026-12-25' });
  check('Overlapping priority resolution', overlap.primary?.id === 'test-high-priority', `Winner: ${overlap.primary?.name}`);

  return results;
}

const EMPTY_CUSTOM_HOLIDAY: CelebrationDefinition = {
  id: '',
  name: '',
  theme: 'national_day',
  enabled: true,
  priority: 95,
  countries: ['TZ'],
  ruleType: 'fixed',
  month: 1,
  day: 1,
  daysBefore: 0,
  daysAfter: 0,
  greetingEn: 'Happy Celebration, {name}!',
  greetingSw: 'Heri ya Sikukuu, {name}!',
  messageEn: 'Wishing you joy, peace and great entertainment on NeliPlay.',
  messageSw: 'Tunakutakia furaha, amani na burudani bora kwenye NeliPlay.',
  taglineEn: 'Your Home of Swahili Entertainment',
  taglineSw: 'Nyumbani Kwako kwa Burudani ya Kiswahili',
  ctaEn: 'Thank You!',
  ctaSw: 'Asante!',
  accentColor: '#F41E83',
  secondaryColor: '#F59E0B',
  customLogoUrl: '',
  customBackgroundUrl: '',
  isBuiltIn: false,
};

export const AdminCelebrationsCard: React.FC<{ adminToken: string }> = ({ adminToken }) => {
  const { simulation, setSimulation, updateConfigLocally, showSimulatedPopup } = useCelebration();
  const [config, setConfig] = useState<CelebrationsStoreConfig>(DEFAULT_CELEBRATIONS_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Simulator fields
  const [simCountry, setSimCountry] = useState(simulation?.countryCode || 'TZ');
  const [simDate, setSimDate] = useState(simulation?.isoDate || '2026-12-25');
  const [simTimezone, setSimTimezone] = useState(simulation?.timeZone || 'Africa/Dar_es_Salaam');
  const [simName, setSimName] = useState(simulation?.displayName || 'Baynith');
  const [simScenario, setSimScenario] = useState<'auto' | CelebrationPopupKind | 'none'>(
    simulation?.popupScenario || 'auto'
  );

  // Custom holiday form
  const [showAddForm, setShowAddForm] = useState(false);
  const [draft, setDraft] = useState<CelebrationDefinition>({ ...EMPTY_CUSTOM_HOLIDAY });
  const [testResults, setTestResults] = useState<TestResult[] | null>(null);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/celebrations', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as CelebrationsStoreConfig;
      setConfig(data);
      updateConfigLocally(data);
    } catch {
      setErrorMsg('Could not load celebration settings from server.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, updateConfigLocally]);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const handleSave = async (nextConfig: CelebrationsStoreConfig = config) => {
    setSaving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/celebrations', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(nextConfig),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as { ok: boolean; config: CelebrationsStoreConfig };
      setConfig(payload.config);
      updateConfigLocally(payload.config);
      setStatusMsg('Celebration settings saved and applied.');
    } catch {
      setErrorMsg('Failed to save celebration settings.');
    } finally {
      setSaving(false);
    }
  };

  const toggleBuiltIn = (id: string) => {
    setConfig((prev) => {
      const set = new Set(prev.disabledBuiltInIds || []);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      return { ...prev, disabledBuiltInIds: Array.from(set) };
    });
  };

  const updateBuiltInPriority = (id: string, priority: number) => {
    setConfig((prev) => ({
      ...prev,
      builtInOverrides: {
        ...prev.builtInOverrides,
        [id]: { ...(prev.builtInOverrides?.[id] || {}), priority },
      },
    }));
  };

  const handleAddCustomHoliday = () => {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      setErrorMsg('Please enter a holiday name.');
      return;
    }
    const slug =
      draft.id.trim() ||
      `custom-${cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}-${Date.now().toString(36).slice(-4)}`;
    const nextItem: CelebrationDefinition = {
      ...draft,
      id: slug,
      name: cleanName,
      isBuiltIn: false,
    };
    const nextConfig: CelebrationsStoreConfig = {
      ...config,
      customHolidays: [...(config.customHolidays || []), nextItem],
    };
    setConfig(nextConfig);
    setDraft({ ...EMPTY_CUSTOM_HOLIDAY });
    setShowAddForm(false);
    handleSave(nextConfig);
  };

  const handleDeleteCustom = (id: string) => {
    const nextConfig: CelebrationsStoreConfig = {
      ...config,
      customHolidays: (config.customHolidays || []).filter((h) => h.id !== id),
      forceOverrideId: config.forceOverrideId === id ? null : config.forceOverrideId,
    };
    setConfig(nextConfig);
    handleSave(nextConfig);
  };

  const mergedAll = getMergedCelebrations(config);
  const simPreview = resolveActiveCelebrations({
    config,
    countryCode: simCountry,
    timeZone: simTimezone,
    simulatedIsoDate: simDate,
  });

  const applyLivePreview = () => {
    setSimulation({
      countryCode: simCountry,
      isoDate: simDate,
      timeZone: simTimezone,
      displayName: simName,
      popupScenario: simScenario,
    });
    setStatusMsg('Live preview applied across NeliPlay. Use the bottom bar to exit preview.');
  };

  return (
    <div className="space-y-6">
      {/* Header & Global Controls */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F41E83]/15 text-[#F41E83]">
              <PartyPopper className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-extrabold text-white">
                Smart Welcome &amp; Global Celebrations
              </h2>
              <p className="text-xs text-zinc-400">
                Manage automatic worldwide holidays, seasonal logos, personalized greetings &amp; live preview simulator.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchConfig}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Reload
            </button>
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#d9146b] px-4 py-2 text-xs font-bold text-white transition-colors"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-200">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3.5 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-white/10">
          <label className="flex items-center justify-between gap-3 rounded-lg bg-[#181822] border border-white/10 p-3 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-white">Master Celebrations Switch</p>
              <p className="text-[11px] text-zinc-400">Turn seasonal themes on/off globally</p>
            </div>
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="h-4 w-4 accent-[#F41E83]"
            />
          </label>

          <div className="rounded-lg bg-[#181822] border border-white/10 p-3">
            <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
              Force Override Mode
            </label>
            <select
              value={config.forceOverrideId || ''}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, forceOverrideId: e.target.value || null }))
              }
              className="w-full rounded-md bg-[#0E0E14] border border-white/15 px-2.5 py-1.5 text-xs text-white focus:border-[#F41E83] focus:outline-none"
            >
              <option value="">Auto Calendar (Recommended)</option>
              <option value="NONE">Force Original NeliPlay Branding</option>
              {mergedAll.map((h) => (
                <option key={h.id} value={h.id}>
                  Force: {h.name}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg bg-[#181822] border border-white/10 p-3">
            <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
              Islamic Moon-Sighting Offset
            </label>
            <select
              value={config.islamicDayOffset || 0}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, islamicDayOffset: Number(e.target.value) }))
              }
              className="w-full rounded-md bg-[#0E0E14] border border-white/15 px-2.5 py-1.5 text-xs text-white focus:border-[#F41E83] focus:outline-none"
            >
              <option value={-2}>-2 days</option>
              <option value={-1}>-1 day</option>
              <option value={0}>0 (Standard Umm al-Qura)</option>
              <option value={1}>+1 day (East Africa / Local sighting)</option>
              <option value={2}>+2 days</option>
            </select>
          </div>
        </div>
      </div>

      {/* Live Preview & Testing Simulator */}
      <div className="rounded-xl border border-amber-500/30 bg-[#15121B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Eye className="h-5 w-5 text-amber-400" />
            <div>
              <h3 className="font-display text-base font-bold text-white">
                Live Preview &amp; Testing Simulator
              </h3>
              <p className="text-xs text-zinc-400">
                Simulate any country, date, timezone, display name and popup scenario without changing live users.
              </p>
            </div>
          </div>
          {simulation && (
            <button
              type="button"
              onClick={() => setSimulation(null)}
              className="rounded-md bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-white"
            >
              Exit Preview
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SIM_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setSimCountry(p.countryCode);
                setSimDate(p.isoDate);
                setSimTimezone(p.timeZone);
              }}
              className="rounded-md border border-white/10 bg-[#1F1B29] hover:border-amber-400/50 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition-colors"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Country</label>
            <select
              value={simCountry}
              onChange={(e) => {
                const c = e.target.value;
                setSimCountry(c);
                const found = COUNTRY_OPTIONS.find((x) => x.code === c);
                if (found) setSimTimezone(found.defaultTimezone);
              }}
              className="w-full rounded-md bg-[#0E0E14] border border-white/15 px-2.5 py-1.5 text-xs text-white"
            >
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Simulated Date</label>
            <input
              type="date"
              value={simDate}
              onChange={(e) => setSimDate(e.target.value)}
              className="w-full rounded-md bg-[#0E0E14] border border-white/15 px-2.5 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Timezone</label>
            <input
              type="text"
              value={simTimezone}
              onChange={(e) => setSimTimezone(e.target.value)}
              className="w-full rounded-md bg-[#0E0E14] border border-white/15 px-2.5 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Test User Name</label>
            <input
              type="text"
              value={simName}
              onChange={(e) => setSimName(e.target.value)}
              placeholder="Blank = Dear NeliPlay User"
              className="w-full rounded-md bg-[#0E0E14] border border-white/15 px-2.5 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Popup Scenario</label>
            <select
              value={simScenario}
              onChange={(e) => setSimScenario(e.target.value as 'auto' | CelebrationPopupKind | 'none')}
              className="w-full rounded-md bg-[#0E0E14] border border-white/15 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="auto">Auto (Active Holiday)</option>
              <option value="first_time_visitor">First-Time Visitor</option>
              <option value="new_account">New Account Welcome</option>
              <option value="holiday_greeting">Holiday Greeting</option>
              <option value="appreciation">Appreciation Message</option>
              <option value="none">No Popup</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0E0E14] p-3">
          <div className="flex items-center gap-3">
            <NeliLogoMark
              size={40}
              theme={simPreview.primary?.theme || null}
              customLogoUrl={simPreview.primary?.customLogoUrl}
              disableSeasonal={!simPreview.primary}
            />
            <div className="text-xs">
              <p className="font-bold text-white">
                {simPreview.primary ? simPreview.primary.name : 'Original NeliPlay Branding'}
              </p>
              <p className="text-zinc-400">
                User name preview:{' '}
                <strong className="text-zinc-200">{resolveSafeDisplayName(simName).name}</strong> ·{' '}
                {simPreview.activeList.length} active match(es)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={applyLivePreview}
              className="rounded-lg bg-amber-500 hover:bg-amber-400 px-3.5 py-2 text-xs font-bold text-black transition-colors"
            >
              Apply Live Preview
            </button>
            <button
              type="button"
              onClick={() => {
                applyLivePreview();
                const kind = simScenario === 'auto' || simScenario === 'none' ? undefined : simScenario;
                window.setTimeout(() => showSimulatedPopup(kind), 120);
              }}
              className="rounded-lg bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
            >
              Test Popup Now
            </button>
            <button
              type="button"
              onClick={() => setTestResults(runCelebrationSelfTests(config))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-900/50 px-3 py-2 text-xs font-semibold text-emerald-200 transition-colors"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Run Self-Tests
            </button>
          </div>
        </div>

        {testResults && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2">
            {testResults.map((r) => (
              <div
                key={r.name}
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                  r.passed
                    ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-100'
                    : 'border-rose-500/30 bg-rose-950/25 text-rose-100'
                }`}
              >
                {r.passed ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold truncate">{r.name}</p>
                  <p className="text-[10px] opacity-80 truncate">{r.detail}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Special Appreciation Message Editor */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Special Appreciation Message
            </h3>
            <p className="text-xs text-zinc-400">
              Shown with lowest priority (never overlaps welcome or holiday popups).
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={config.appreciation.enabled}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  appreciation: { ...prev.appreciation, enabled: e.target.checked },
                }))
              }
              className="h-4 w-4 accent-[#F41E83]"
            />
            Enabled
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="text"
            value={config.appreciation.titleEn}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                appreciation: { ...prev.appreciation, titleEn: e.target.value },
              }))
            }
            placeholder="Title (EN) — supports {name}"
            className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={config.appreciation.titleSw}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                appreciation: { ...prev.appreciation, titleSw: e.target.value },
              }))
            }
            placeholder="Title (SW) — supports {name}"
            className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
          />
          <textarea
            rows={2}
            value={config.appreciation.messageEn}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                appreciation: { ...prev.appreciation, messageEn: e.target.value },
              }))
            }
            placeholder="Message (EN)"
            className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
          />
          <textarea
            rows={2}
            value={config.appreciation.messageSw}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                appreciation: { ...prev.appreciation, messageSw: e.target.value },
              }))
            }
            placeholder="Message (SW)"
            className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
          />
        </div>
      </div>

      {/* Custom Holidays Manager */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Custom Holidays &amp; Campaigns ({config.customHolidays.length})
            </h3>
            <p className="text-xs text-zinc-400">
              Add regional celebrations, NeliPlay anniversaries or custom artwork URLs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#d9146b] px-3 py-2 text-xs font-bold text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Custom Holiday
          </button>
        </div>

        {showAddForm && (
          <div className="rounded-lg border border-white/15 bg-[#181822] p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                placeholder="Holiday Name"
                className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
              />
              <select
                value={draft.theme}
                onChange={(e) => setDraft((p) => ({ ...p, theme: e.target.value as CelebrationThemeKey }))}
                className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
              >
                {THEME_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    Theme: {t.label}
                  </option>
                ))}
              </select>
              <select
                value={draft.ruleType}
                onChange={(e) => setDraft((p) => ({ ...p, ruleType: e.target.value as HolidayRuleType }))}
                className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
              >
                <option value="fixed">Annual Fixed Date</option>
                <option value="date_range">Specific Date Range</option>
              </select>
              <input
                type="text"
                value={draft.countries.join(',')}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    countries: e.target.value
                      .split(',')
                      .map((x) => x.trim().toUpperCase())
                      .filter(Boolean),
                  }))
                }
                placeholder="Countries (e.g. TZ,KE or GLOBAL)"
                className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>

            {draft.ruleType === 'fixed' ? (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={draft.month || 1}
                  onChange={(e) => setDraft((p) => ({ ...p, month: Number(e.target.value) }))}
                  placeholder="Month (1-12)"
                  className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={draft.day || 1}
                  onChange={(e) => setDraft((p) => ({ ...p, day: Number(e.target.value) }))}
                  placeholder="Day (1-31)"
                  className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={14}
                  value={draft.daysBefore}
                  onChange={(e) => setDraft((p) => ({ ...p, daysBefore: Number(e.target.value) }))}
                  placeholder="Days before"
                  className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={14}
                  value={draft.daysAfter}
                  onChange={(e) => setDraft((p) => ({ ...p, daysAfter: Number(e.target.value) }))}
                  placeholder="Days after"
                  className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={draft.priority}
                  onChange={(e) => setDraft((p) => ({ ...p, priority: Number(e.target.value) }))}
                  placeholder="Priority"
                  className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="date"
                  value={draft.startDate || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, startDate: e.target.value }))}
                  className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
                />
                <input
                  type="date"
                  value={draft.endDate || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, endDate: e.target.value }))}
                  className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={draft.priority}
                  onChange={(e) => setDraft((p) => ({ ...p, priority: Number(e.target.value) }))}
                  placeholder="Priority"
                  className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={draft.greetingEn}
                onChange={(e) => setDraft((p) => ({ ...p, greetingEn: e.target.value }))}
                placeholder="Greeting (EN) — {name}"
                className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={draft.greetingSw}
                onChange={(e) => setDraft((p) => ({ ...p, greetingSw: e.target.value }))}
                placeholder="Greeting (SW) — {name}"
                className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={draft.customLogoUrl || ''}
                onChange={(e) => setDraft((p) => ({ ...p, customLogoUrl: e.target.value }))}
                placeholder="Optional custom seasonal logo HTTPS URL"
                className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={draft.customBackgroundUrl || ''}
                onChange={(e) => setDraft((p) => ({ ...p, customBackgroundUrl: e.target.value }))}
                placeholder="Optional custom background HTTPS URL"
                className="rounded-md bg-[#0E0E14] border border-white/15 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                Accent
                <input
                  type="color"
                  value={draft.accentColor}
                  onChange={(e) => setDraft((p) => ({ ...p, accentColor: e.target.value }))}
                  className="h-7 w-10 rounded bg-transparent cursor-pointer"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                Secondary
                <input
                  type="color"
                  value={draft.secondaryColor}
                  onChange={(e) => setDraft((p) => ({ ...p, secondaryColor: e.target.value }))}
                  className="h-7 w-10 rounded bg-transparent cursor-pointer"
                />
              </label>
              <button
                type="button"
                onClick={handleAddCustomHoliday}
                className="ml-auto rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-bold text-white"
              >
                Create &amp; Save
              </button>
            </div>
          </div>
        )}

        {config.customHolidays.length > 0 && (
          <div className="space-y-2">
            {config.customHolidays.map((h) => (
              <div
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#181822] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-3">
                  <NeliLogoMark size={30} theme={h.theme} customLogoUrl={h.customLogoUrl} />
                  <div>
                    <p className="font-bold text-white">{h.name}</p>
                    <p className="text-[11px] text-zinc-400">
                      {h.countries.join(', ')} · Priority {h.priority} ·{' '}
                      {h.ruleType === 'fixed' ? `${h.month}/${h.day}` : `${h.startDate} → ${h.endDate}`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteCustom(h.id)}
                  aria-label={`Delete ${h.name}`}
                  className="inline-flex items-center gap-1 rounded-md bg-rose-950/60 hover:bg-rose-900/80 border border-rose-500/30 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Built-in Global Holiday Calendar */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-3">
        <div>
          <h3 className="font-display text-base font-bold text-white">
            Built-in Global Holiday Calendar ({BUILT_IN_CELEBRATIONS.length})
          </h3>
          <p className="text-xs text-zinc-400">
            Automatically detects fixed, movable (Easter, Thanksgiving) and lunar (Eid, Diwali, Chinese New Year) dates.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[460px] overflow-y-auto pr-1">
          {mergedAll
            .filter((h) => h.isBuiltIn)
            .map((h) => {
              const disabled = (config.disabledBuiltInIds || []).includes(h.id);
              return (
                <div
                  key={h.id}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-xs ${
                    disabled
                      ? 'border-white/5 bg-[#101016] opacity-60'
                      : 'border-white/10 bg-[#181822]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <NeliLogoMark size={30} theme={h.theme} disableSeasonal={disabled} />
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{h.name}</p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {h.countries.includes('GLOBAL') ? 'Global' : h.countries.join(', ')} ·{' '}
                        {h.ruleType === 'fixed' ? `${h.month}/${h.day}` : h.ruleType}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={h.priority}
                      onChange={(e) => updateBuiltInPriority(h.id, Number(e.target.value) || 50)}
                      title="Priority"
                      className="w-12 rounded bg-[#0E0E14] border border-white/15 px-1.5 py-1 text-center text-[11px] text-white"
                    />
                    <input
                      type="checkbox"
                      checked={!disabled}
                      onChange={() => toggleBuiltIn(h.id)}
                      title="Enable holiday"
                      className="h-4 w-4 accent-[#F41E83]"
                    />
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
};
