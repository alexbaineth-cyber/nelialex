import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Tv,
  X,
} from 'lucide-react';

type ChannelCategory = 'sports' | 'news' | 'cinema' | 'kids' | 'music' | 'general';
type StreamType = 'auto' | 'hls' | 'dash' | 'mp4';

interface ManagedChannel {
  id: string;
  code: string;
  name: string;
  category: ChannelCategory;
  country: string;
  description: string;
  currentShow: string;
  nextShow: string;
  logoUrl: string;
  streamUrl: string;
  streamType: StreamType;
  isActive: boolean;
  sortOrder: number;
  isDemo?: boolean;
  updatedAt: number;
}

interface ChannelDraft {
  id: string | null;
  code: string;
  name: string;
  category: ChannelCategory;
  country: string;
  streamType: StreamType;
  streamUrl: string;
  logoUrl: string;
  currentShow: string;
  nextShow: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
}

const EMPTY_DRAFT: ChannelDraft = {
  id: null,
  code: '',
  name: '',
  category: 'general',
  country: 'TZ',
  streamType: 'auto',
  streamUrl: '',
  logoUrl: '',
  currentShow: '',
  nextShow: '',
  description: '',
  sortOrder: 1,
  isActive: true,
};

const CATEGORY_OPTIONS: { value: ChannelCategory; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'sports', label: 'Sports' },
  { value: 'news', label: 'News' },
  { value: 'cinema', label: 'Movies / Cinema' },
  { value: 'kids', label: 'Kids' },
  { value: 'music', label: 'Music' },
];

const STREAM_TYPE_OPTIONS: { value: StreamType; label: string }[] = [
  { value: 'auto', label: 'Auto-detect (.m3u8 / .mpd / .mp4)' },
  { value: 'hls', label: 'HLS (.m3u8)' },
  { value: 'dash', label: 'MPEG-DASH (.mpd)' },
  { value: 'mp4', label: 'MP4 / WebM' },
];

interface AdminChannelsCardProps {
  adminToken: string;
}

export const AdminChannelsCard: React.FC<AdminChannelsCardProps> = ({ adminToken }) => {
  const [channels, setChannels] = useState<ManagedChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const [draft, setDraft] = useState<ChannelDraft>({ ...EMPTY_DRAFT });
  const [formOpen, setFormOpen] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const apiJsonUrl = `${origin}/api/channels`;
  const apiM3uUrl = `${origin}/api/channels.m3u`;

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const fetchChannels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/channels', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load live channels.');
      }
      const list = Array.isArray(data?.channels) ? (data.channels as ManagedChannel[]) : [];
      setChannels(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch channels.');
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    fetchChannels();
  }, [fetchChannels]);

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      (ch) =>
        ch.name.toLowerCase().includes(q) ||
        ch.code.toLowerCase().includes(q) ||
        ch.category.toLowerCase().includes(q) ||
        ch.streamUrl.toLowerCase().includes(q)
    );
  }, [channels, searchQuery]);

  const activeCount = useMemo(() => channels.filter((c) => c.isActive).length, [channels]);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
    } catch {
      setError('Could not copy automatically. Select and copy the URL manually.');
    }
  };

  const openCreateForm = () => {
    setDraft({
      ...EMPTY_DRAFT,
      sortOrder: channels.length + 1,
    });
    setFormOpen(true);
    setError(null);
  };

  const openEditForm = (ch: ManagedChannel) => {
    setDraft({
      id: ch.id,
      code: ch.code,
      name: ch.name,
      category: ch.category,
      country: ch.country,
      streamType: ch.streamType,
      streamUrl: ch.streamUrl,
      logoUrl: ch.logoUrl,
      currentShow: ch.currentShow,
      nextShow: ch.nextShow,
      description: ch.description,
      sortOrder: ch.sortOrder,
      isActive: ch.isActive,
    });
    setFormOpen(true);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!draft.name.trim()) {
      setError('Channel name is required.');
      return;
    }
    if (!draft.streamUrl.trim()) {
      setError('Stream URL is required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        code: draft.code.trim(),
        name: draft.name.trim(),
        category: draft.category,
        country: draft.country.trim().toUpperCase() || 'GLOBAL',
        streamType: draft.streamType,
        streamUrl: draft.streamUrl.trim(),
        logoUrl: draft.logoUrl.trim(),
        currentShow: draft.currentShow.trim(),
        nextShow: draft.nextShow.trim(),
        description: draft.description.trim(),
        sortOrder: Number(draft.sortOrder) || 1,
        isActive: draft.isActive,
      };
      const isEdit = Boolean(draft.id);
      const url = isEdit
        ? `/api/admin/channels/${encodeURIComponent(draft.id as string)}`
        : '/api/admin/channels';
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to save channel.');
      }
      const saved = data.channel as ManagedChannel;
      setFormOpen(false);
      setDraft({ ...EMPTY_DRAFT });
      await fetchChannels();
      showTempNotice(isEdit ? `Updated "${saved.name}".` : `Added "${saved.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save channel.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (ch: ManagedChannel) => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/channels/${encodeURIComponent(ch.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ isActive: !ch.isActive }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to update status.');
      }
      await fetchChannels();
      showTempNotice(`${ch.name} is now ${!ch.isActive ? 'live' : 'hidden'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update channel status.');
    }
  };

  const handleDelete = async (ch: ManagedChannel) => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/channels/${encodeURIComponent(ch.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to delete channel.');
      }
      setPendingDeleteId(null);
      await fetchChannels();
      showTempNotice(`Deleted "${ch.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete channel.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Public API Endpoints */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Radio className="h-5 w-5 text-[#F41E83]" />
              <h2 className="font-display text-lg font-bold text-white">
                Live Channels API Server
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">
              Manage your own authorized HLS (.m3u8), MPEG-DASH (.mpd), and MP4 stream links from
              one lightweight server API so your mobile, TV, and web apps stay fast. Only add links
              you own or have official distribution rights for (no third-party DRM bypass keys).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={fetchChannels}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1A1A24] hover:bg-[#232332] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-3.5 py-2 text-xs font-bold text-white transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Channel
            </button>
          </div>
        </div>

        {/* Summary Counters + App API Endpoints */}
        <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-3 pt-2 border-t border-white/8">
          <div className="flex items-center gap-3">
            <div className="rounded-lg border border-white/10 bg-[#181822] px-3.5 py-2">
              <p className="text-[10px] uppercase tracking-wider text-zinc-400">Total</p>
              <p className="font-mono-tabular text-base font-bold text-white">{channels.length}</p>
            </div>
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-3.5 py-2">
              <p className="text-[10px] uppercase tracking-wider text-emerald-300">Active</p>
              <p className="font-mono-tabular text-base font-bold text-emerald-200">{activeCount}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#181822] px-3 py-2 min-w-0">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  JSON API (App / TV)
                </p>
                <p className="truncate font-mono-tabular text-xs text-sky-300">{apiJsonUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(apiJsonUrl, 'json')}
                className="shrink-0 rounded-md border border-white/10 bg-white/5 hover:bg-white/15 p-1.5 text-zinc-200 transition-colors"
                aria-label="Copy JSON API URL"
              >
                {copiedKey === 'json' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#181822] px-3 py-2 min-w-0">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  M3U Playlist Export
                </p>
                <p className="truncate font-mono-tabular text-xs text-sky-300">{apiM3uUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(apiM3uUrl, 'm3u')}
                className="shrink-0 rounded-md border border-white/10 bg-white/5 hover:bg-white/15 p-1.5 text-zinc-200 transition-colors"
                aria-label="Copy M3U Playlist URL"
              >
                {copiedKey === 'm3u' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {notice && (
          <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/25 px-3.5 py-2 text-xs text-emerald-200">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}
      </div>

      {/* Add / Edit Channel Form */}
      {formOpen && (
        <div className="rounded-xl border border-white/10 bg-[#12121A] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-white">
              {draft.id ? `Edit Channel: ${draft.name || draft.code}` : 'Add New Live Channel'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setDraft({ ...EMPTY_DRAFT });
              }}
              className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              aria-label="Close form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSave} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-zinc-300">Channel Code</span>
                <input
                  type="text"
                  value={draft.code}
                  onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
                  placeholder="e.g. CH-01"
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
              </label>

              <label className="space-y-1 block sm:col-span-1 lg:col-span-2">
                <span className="text-[11px] font-semibold text-zinc-300">Channel Name *</span>
                <input
                  type="text"
                  required
                  value={draft.name}
                  onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                  placeholder="e.g. Channel 1 HD"
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-zinc-300">Order</span>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={draft.sortOrder}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, sortOrder: Number(e.target.value) || 0 }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 text-xs text-white focus:border-[#F41E83] focus:outline-none"
                />
              </label>
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] font-semibold text-zinc-300">
                Stream URL (HLS .m3u8 / DASH .mpd / MP4) *
              </span>
              <input
                type="url"
                required
                value={draft.streamUrl}
                onChange={(e) => setDraft((d) => ({ ...d, streamUrl: e.target.value }))}
                placeholder="https://example.com/live/stream.m3u8"
                className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 font-mono-tabular text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-zinc-300">Format</span>
                <select
                  value={draft.streamType}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, streamType: e.target.value as StreamType }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-2.5 py-2 text-xs text-white focus:border-[#F41E83] focus:outline-none"
                >
                  {STREAM_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-zinc-300">Category</span>
                <select
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, category: e.target.value as ChannelCategory }))
                  }
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-2.5 py-2 text-xs text-white focus:border-[#F41E83] focus:outline-none"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-zinc-300">Logo URL (optional)</span>
                <input
                  type="url"
                  value={draft.logoUrl}
                  onChange={(e) => setDraft((d) => ({ ...d, logoUrl: e.target.value }))}
                  placeholder="https://example.com/logo.png"
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-zinc-300">Country Code</span>
                <input
                  type="text"
                  maxLength={6}
                  value={draft.country}
                  onChange={(e) => setDraft((d) => ({ ...d, country: e.target.value.toUpperCase() }))}
                  placeholder="TZ or GLOBAL"
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-zinc-300">Now Playing (optional)</span>
                <input
                  type="text"
                  value={draft.currentShow}
                  onChange={(e) => setDraft((d) => ({ ...d, currentShow: e.target.value }))}
                  placeholder="Live Broadcast"
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-semibold text-zinc-300">Up Next (optional)</span>
                <input
                  type="text"
                  value={draft.nextShow}
                  onChange={(e) => setDraft((d) => ({ ...d, nextShow: e.target.value }))}
                  placeholder="Evening Show"
                  className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
                />
              </label>
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] font-semibold text-zinc-300">Description (optional)</span>
              <textarea
                rows={2}
                value={draft.description}
                onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                placeholder="Short description for viewers..."
                className="w-full rounded-lg border border-white/10 bg-[#181822] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none resize-none"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/8">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isActive}
                  onChange={(e) => setDraft((d) => ({ ...d, isActive: e.target.checked }))}
                  className="accent-[#F41E83]"
                />
                <span>Active (served by /api/channels &amp; /api/channels.m3u)</span>
              </label>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#e01977] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white transition-colors"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {draft.id ? 'Save Changes' : 'Add Channel'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Managed Channels List */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display text-sm font-bold text-white">
            Managed Channels ({filteredChannels.length})
          </h3>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by name, code, or format..."
              className="w-full rounded-lg border border-white/10 bg-[#181822] py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-zinc-400 gap-2 text-xs">
            <Loader2 className="h-4 w-4 animate-spin text-[#F41E83]" />
            Loading channels...
          </div>
        ) : filteredChannels.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/10 py-10 text-center text-xs text-zinc-400">
            No channels match your filter. Click Add Channel to create one.
          </div>
        ) : (
          <div className="divide-y divide-white/8">
            {filteredChannels.map((ch) => {
              const confirmingDelete = pendingDeleteId === ch.id;
              return (
                <div
                  key={ch.id}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-3 py-3 px-2 rounded-lg hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#1A1A24] overflow-hidden">
                      {ch.logoUrl ? (
                        <img
                          src={ch.logoUrl}
                          alt={ch.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain p-1"
                        />
                      ) : (
                        <Tv className="h-4 w-4 text-zinc-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-white truncate">
                          {ch.name}
                        </span>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono-tabular text-zinc-200">
                          {ch.code}
                        </span>
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-300">
                          {ch.streamType}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            ch.isActive
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-zinc-700/50 text-zinc-400'
                          }`}
                        >
                          {ch.isActive ? 'Live' : 'Hidden'}
                        </span>
                        {ch.isDemo && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            Demo
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate font-mono-tabular text-[11px] text-zinc-400 max-w-xl">
                        {ch.streamUrl}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(`${apiJsonUrl}/${encodeURIComponent(ch.code)}`, ch.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#1A1A24] hover:bg-[#242432] px-2.5 py-1.5 text-[11px] text-zinc-200 transition-colors"
                      title="Copy channel API endpoint"
                    >
                      {copiedKey === ch.id ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      API
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(ch)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#1A1A24] hover:bg-[#242432] px-2.5 py-1.5 text-[11px] text-zinc-200 transition-colors"
                      title={ch.isActive ? 'Hide channel' : 'Publish channel'}
                    >
                      {ch.isActive ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(ch)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#1A1A24] hover:bg-[#242432] px-2.5 py-1.5 text-[11px] text-zinc-200 transition-colors"
                      title="Edit channel"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    {confirmingDelete ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(ch)}
                          className="rounded-md bg-rose-600 hover:bg-rose-500 px-2.5 py-1.5 text-[11px] font-bold text-white"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(null)}
                          className="rounded-md border border-white/10 px-2 py-1.5 text-[11px] text-zinc-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(ch.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#1A1A24] hover:bg-rose-950/60 hover:border-rose-500/40 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:text-rose-200 transition-colors"
                        title="Delete channel"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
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
