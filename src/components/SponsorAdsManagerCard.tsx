import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  Megaphone,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { invalidatePublicAdConfig } from './AdsterraAds';

type SponsorRegion = 'all' | 'TZ' | 'KE' | 'global';
type SponsorPlacement = 'break' | 'banner' | 'both';

interface SponsorAdItem {
  id: string;
  title: string;
  sponsorName: string;
  imageUrl: string;
  clickUrl: string;
  ctaLabel: string;
  region: SponsorRegion;
  placement: SponsorPlacement;
  active: boolean;
  impressions: number;
  clicks: number;
  createdAt: number;
  updatedAt: number;
}

interface AdSettingsState {
  enableSmartBreaks: boolean;
  quarterMinMinutes: number;
  midpointMinMinutes: number;
  skipAfterSeconds: number;
}

interface StorePayload {
  ads: SponsorAdItem[];
  backupVastUrls: string[];
  settings: AdSettingsState;
}

export const SponsorAdsManagerCard: React.FC<{ adminToken: string }> = ({ adminToken }) => {
  const [store, setStore] = useState<StorePayload>({
    ads: [],
    backupVastUrls: [],
    settings: {
      enableSmartBreaks: true,
      quarterMinMinutes: 30,
      midpointMinMinutes: 10,
      skipAfterSeconds: 5,
    },
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newVastUrl, setNewVastUrl] = useState('');
  const [form, setForm] = useState({
    title: '',
    sponsorName: '',
    imageUrl: '',
    clickUrl: '',
    ctaLabel: 'Open Offer',
    region: 'all' as SponsorRegion,
    placement: 'both' as SponsorPlacement,
  });

  const authHeaders = useCallback(
    () => ({
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    }),
    [adminToken]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/sponsor-ads', { headers: authHeaders() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as StorePayload;
      setStore(json);
    } catch {
      setError('Unable to load sponsor campaigns right now.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const handleSaveSettings = async (nextStore: StorePayload) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/ad-settings', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({
          backupVastUrls: nextStore.backupVastUrls,
          settings: nextStore.settings,
        }),
      });
      if (!res.ok) throw new Error('Failed to save');
      const data = (await res.json()) as { store: StorePayload };
      setStore(data.store);
      invalidatePublicAdConfig();
      flashNotice('Ad break rules & backup VAST rotation saved.');
    } catch {
      setError('Could not save settings. Verify URLs start with https://');
    } finally {
      setSaving(false);
    }
  };

  const handleAddVastUrl = async () => {
    const trimmed = newVastUrl.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      setError('Enter a valid public VAST XML URL starting with https://');
      return;
    }
    if (store.backupVastUrls.includes(trimmed)) {
      setError('That VAST tag URL is already in the rotation list.');
      return;
    }
    const next = { ...store, backupVastUrls: [...store.backupVastUrls, trimmed] };
    setNewVastUrl('');
    await handleSaveSettings(next);
  };

  const handleRemoveVastUrl = async (urlToRemove: string) => {
    const next = {
      ...store,
      backupVastUrls: store.backupVastUrls.filter((u) => u !== urlToRemove),
    };
    await handleSaveSettings(next);
  };

  const handleCreateSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/sponsor-ads', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(form),
      });
      const json = (await res.json()) as { ad?: SponsorAdItem; error?: string };
      if (!res.ok || !json.ad) {
        setError(json.error || 'Could not create sponsor ad.');
        return;
      }
      setStore((prev) => ({ ...prev, ads: [json.ad!, ...prev.ads] }));
      setForm({
        title: '',
        sponsorName: '',
        imageUrl: '',
        clickUrl: '',
        ctaLabel: 'Open Offer',
        region: 'all',
        placement: 'both',
      });
      invalidatePublicAdConfig();
      flashNotice('Direct sponsor ad added to rotation.');
    } catch {
      setError('Network error adding sponsor ad.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (ad: SponsorAdItem) => {
    try {
      const res = await fetch(`/api/admin/sponsor-ads/${encodeURIComponent(ad.id)}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ active: !ad.active }),
      });
      const json = (await res.json()) as { ad?: SponsorAdItem };
      if (res.ok && json.ad) {
        setStore((prev) => ({
          ...prev,
          ads: prev.ads.map((item) => (item.id === ad.id ? json.ad! : item)),
        }));
        invalidatePublicAdConfig();
      }
    } catch {
      setError('Failed to toggle sponsor campaign.');
    }
  };

  const handleDeleteSponsor = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/sponsor-ads/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) {
        setStore((prev) => ({ ...prev, ads: prev.ads.filter((a) => a.id !== id) }));
        invalidatePublicAdConfig();
        flashNotice('Sponsor ad removed.');
      }
    } catch {
      setError('Failed to delete sponsor ad.');
    }
  };

  const totalImpressions = store.ads.reduce((acc, a) => acc + a.impressions, 0);
  const totalClicks = store.ads.reduce((acc, a) => acc + a.clicks, 0);
  const overallCtr =
    totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : '0.00';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-[#F41E83]" />
            <span>Direct Sponsors, VAST Rotation &amp; Smart Breaks</span>
          </h2>
          <p className="text-xs text-zinc-400">
            Ad breaks try VAST tag rotation first, then active direct sponsor creatives, then real Adsterra 300×250.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
          <Check className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-white/10 bg-[#12121A] p-4">
          <p className="text-[11px] text-zinc-400">Direct Sponsor Impressions</p>
          <p className="mt-1 font-display text-2xl font-extrabold font-mono-tabular text-white">
            {totalImpressions.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#12121A] p-4">
          <p className="text-[11px] text-zinc-400">Direct Sponsor Clicks</p>
          <p className="mt-1 font-display text-2xl font-extrabold font-mono-tabular text-[#F41E83]">
            {totalClicks.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#12121A] p-4">
          <p className="text-[11px] text-zinc-400">Average CTR</p>
          <p className="mt-1 font-display text-2xl font-extrabold font-mono-tabular text-emerald-300">
            {overallCtr}%
          </p>
        </div>
      </div>

      {/* Smart Ad-Break Rules */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-white">Smart Ad-Break Rules</h3>
            <p className="text-xs text-zinc-400">
              Automatically adapts breaks to video length so short clips stay smooth and long movies maximize fill.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={store.settings.enableSmartBreaks}
              onChange={(e) =>
                setStore((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, enableSmartBreaks: e.target.checked },
                }))
              }
              className="accent-[#F41E83]"
            />
            <span>Smart Duration Rules</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="space-y-1 text-xs text-zinc-300">
            <span>0/25/50/75% Breaks (min video mins)</span>
            <input
              type="number"
              min={10}
              max={120}
              value={store.settings.quarterMinMinutes}
              onChange={(e) =>
                setStore((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    quarterMinMinutes: Math.max(10, Number(e.target.value) || 30),
                  },
                }))
              }
              className="w-full rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-sm text-white"
            />
          </label>
          <label className="space-y-1 text-xs text-zinc-300">
            <span>0/50% Midpoint Only (min video mins)</span>
            <input
              type="number"
              min={3}
              max={60}
              value={store.settings.midpointMinMinutes}
              onChange={(e) =>
                setStore((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    midpointMinMinutes: Math.max(3, Number(e.target.value) || 10),
                  },
                }))
              }
              className="w-full rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-sm text-white"
            />
          </label>
          <label className="space-y-1 text-xs text-zinc-300">
            <span>Skip Countdown (seconds)</span>
            <input
              type="number"
              min={3}
              max={10}
              value={store.settings.skipAfterSeconds}
              onChange={(e) =>
                setStore((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    skipAfterSeconds: Math.min(10, Math.max(3, Number(e.target.value) || 5)),
                  },
                }))
              }
              className="w-full rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-sm text-white"
            />
          </label>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSaveSettings(store)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white transition-colors"
        >
          <Save className="h-3.5 w-3.5" />
          <span>Save Ad-Break Rules</span>
        </button>
      </div>

      {/* Backup VAST Tag Rotation */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
        <div>
          <h3 className="font-display text-sm font-bold text-white">Backup VAST Tag Rotation</h3>
          <p className="text-xs text-zinc-400">
            Add extra public VAST XML tag URLs from other ad networks. If Adsterra returns empty, NeliPlay tries the next tag automatically.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={newVastUrl}
            onChange={(e) => setNewVastUrl(e.target.value)}
            placeholder="https://example-ad-network.com/vast.xml?..."
            className="flex-1 rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-xs text-white placeholder:text-zinc-500"
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleAddVastUrl()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-semibold text-white transition-colors shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add VAST Tag</span>
          </button>
        </div>

        {store.backupVastUrls.length === 0 ? (
          <p className="text-xs text-zinc-500">
            No extra backup VAST tags added yet. Using the default Adsterra VAST tag.
          </p>
        ) : (
          <ul className="space-y-2">
            {store.backupVastUrls.map((url, idx) => (
              <li
                key={url}
                className="flex items-center justify-between gap-3 rounded-lg border border-white/8 bg-[#0E0E15] px-3 py-2 text-xs"
              >
                <span className="truncate text-zinc-300 font-mono">
                  #{idx + 1} · {url}
                </span>
                <button
                  type="button"
                  onClick={() => void handleRemoveVastUrl(url)}
                  aria-label="Remove VAST URL"
                  className="text-zinc-400 hover:text-rose-400 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Add Direct Sponsor Campaign */}
      <form
        onSubmit={handleCreateSponsor}
        className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4"
      >
        <div>
          <h3 className="font-display text-sm font-bold text-white">Add Direct Sponsor Ad</h3>
          <p className="text-xs text-zinc-400">
            Runs inside player ad breaks whenever VAST has no fill, tracking real impressions and clicks automatically.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            required
            placeholder="Campaign title (e.g. Fast Printing Dar es Salaam)"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            className="rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-xs text-white placeholder:text-zinc-500"
          />
          <input
            type="text"
            required
            placeholder="Sponsor name (e.g. Classic Brand Tanzania)"
            value={form.sponsorName}
            onChange={(e) => setForm((f) => ({ ...f, sponsorName: e.target.value }))}
            className="rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-xs text-white placeholder:text-zinc-500"
          />
          <input
            type="text"
            required
            placeholder="Banner image URL (https://... or /assets/...)"
            value={form.imageUrl}
            onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
            className="rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-xs text-white placeholder:text-zinc-500"
          />
          <input
            type="url"
            required
            placeholder="Destination / WhatsApp URL (https://...)"
            value={form.clickUrl}
            onChange={(e) => setForm((f) => ({ ...f, clickUrl: e.target.value }))}
            className="rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-xs text-white placeholder:text-zinc-500"
          />
          <input
            type="text"
            placeholder="Button label (e.g. Chat WhatsApp)"
            value={form.ctaLabel}
            onChange={(e) => setForm((f) => ({ ...f, ctaLabel: e.target.value }))}
            className="rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-xs text-white placeholder:text-zinc-500"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={form.region}
              onChange={(e) =>
                setForm((f) => ({ ...f, region: e.target.value as SponsorRegion }))
              }
              className="rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-xs text-white"
            >
              <option value="all">All Regions</option>
              <option value="TZ">Tanzania (TZ)</option>
              <option value="KE">Kenya (KE)</option>
              <option value="global">Outside TZ/KE</option>
            </select>
            <select
              value={form.placement}
              onChange={(e) =>
                setForm((f) => ({ ...f, placement: e.target.value as SponsorPlacement }))
              }
              className="rounded-lg border border-white/12 bg-[#0E0E15] px-3 py-2 text-xs text-white"
            >
              <option value="both">Break + Banner</option>
              <option value="break">Player Ad Break</option>
              <option value="banner">Banner Only</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Sponsor Campaign</span>
        </button>
      </form>

      {/* Active Campaigns List */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] overflow-hidden">
        <div className="border-b border-white/10 px-5 py-3.5">
          <h3 className="font-display text-sm font-bold text-white">
            Direct Sponsor Campaigns ({store.ads.length})
          </h3>
        </div>
        {store.ads.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-400">
            No custom direct sponsor campaigns added yet. Player breaks will rotate VAST tags and then real Adsterra 300×250 ads.
          </div>
        ) : (
          <div className="divide-y divide-white/8">
            {store.ads.map((ad) => {
              const ctr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : '0.00';
              return (
                <div
                  key={ad.id}
                  className="flex flex-wrap items-center justify-between gap-4 p-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={ad.imageUrl}
                      alt={ad.title}
                      className="h-12 w-20 rounded-md object-cover bg-[#181822] shrink-0"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-bold text-white truncate">{ad.title}</p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {ad.sponsorName} · Region: {ad.region.toUpperCase()} · {ad.placement}
                      </p>
                      <a
                        href={ad.clickUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-[#F41E83] hover:underline truncate max-w-xs"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{ad.clickUrl}</span>
                      </a>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono-tabular">
                    <div className="text-right">
                      <p className="text-white font-semibold">{ad.impressions.toLocaleString()}</p>
                      <p className="text-[10px] text-zinc-500">Views</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[#F41E83] font-semibold">{ad.clicks.toLocaleString()}</p>
                      <p className="text-[10px] text-zinc-500">Clicks</p>
                    </div>
                    <div className="text-right">
                      <p className="text-emerald-300 font-semibold">{ctr}%</p>
                      <p className="text-[10px] text-zinc-500">CTR</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(ad)}
                      className={`rounded-md px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                        ad.active
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-white/5 text-zinc-400 border border-white/10'
                      }`}
                    >
                      {ad.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSponsor(ad.id)}
                      aria-label="Delete sponsor"
                      className="text-zinc-400 hover:text-rose-400 p-1"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
