import React, { useEffect, useState } from 'react';
import { Check, Loader2, Radio, RefreshCw, Save, SlidersHorizontal } from 'lucide-react';

export interface EmbedRemoteConfigClient {
  autoplay: boolean;
  shortsAutoAdvance: boolean;
  showIntro: boolean;
  showTitleBar: boolean;
  showControls: boolean;
  showEpisodesButton: boolean;
  showAudioMenu: boolean;
  showSubtitles: boolean;
  forceAppOnly: boolean;
  accentColor: string;
  watermarkLabel: string;
  customNoticeText: string;
  updatedAt?: number;
}

const DEFAULT_CFG: EmbedRemoteConfigClient = {
  autoplay: true,
  shortsAutoAdvance: true,
  showIntro: true,
  showTitleBar: true,
  showControls: true,
  showEpisodesButton: true,
  showAudioMenu: true,
  showSubtitles: true,
  forceAppOnly: false,
  accentColor: '#F41E83',
  watermarkLabel: '',
  customNoticeText: '',
};

const ACCENT_PRESETS = ['#F41E83', '#E50914', '#22C55E', '#3B82F6', '#A855F7', '#F59E0B'];

interface EmbedRemoteControlCardProps {
  adminToken: string;
}

export const EmbedRemoteControlCard: React.FC<EmbedRemoteControlCardProps> = ({ adminToken }) => {
  const [config, setConfig] = useState<EmbedRemoteConfigClient>(DEFAULT_CFG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCurrent = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/embed-config', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) throw new Error('Failed to load live embed settings.');
      const data = (await res.json()) as Partial<EmbedRemoteConfigClient>;
      setConfig({ ...DEFAULT_CFG, ...data });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load embed config.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (adminToken) void loadCurrent();
  }, [adminToken]);

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/embed-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(config),
      });
      if (!res.ok) throw new Error('Could not save live embed settings.');
      const data = (await res.json()) as { config?: EmbedRemoteConfigClient };
      if (data.config) setConfig({ ...DEFAULT_CFG, ...data.config });
      setStatusMsg('Saved! All existing Blogger embeds now use these settings automatically.');
      window.setTimeout(() => setStatusMsg(null), 5000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const toggle = (key: keyof EmbedRemoteConfigClient) => {
    setConfig((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleItems: Array<{
    key: keyof EmbedRemoteConfigClient;
    label: string;
    desc: string;
    highlight?: boolean;
  }> = [
    {
      key: 'autoplay',
      label: 'Auto-Start Playback',
      desc: 'Start movies & series automatically when the Blogger post opens.',
    },
    {
      key: 'shortsAutoAdvance',
      label: 'Shorts Auto-Play Next',
      desc: 'Automatically advance to the next Short / episode when one ends.',
      highlight: true,
    },
    {
      key: 'showIntro',
      label: 'Netflix-Style NeliPlay Intro',
      desc: 'Play the brief NeliPlay splash intro before video starts.',
    },
    {
      key: 'showTitleBar',
      label: 'Title & Episode Header Bar',
      desc: 'Show copyable title + S/E pill at the top of the player.',
    },
    {
      key: 'showControls',
      label: 'Custom Player Controls',
      desc: 'Show seek bar, play/pause, mute, and fullscreen buttons.',
    },
    {
      key: 'showEpisodesButton',
      label: 'Episodes Drawer Button',
      desc: 'Allow switching episodes inside the embedded player.',
    },
    {
      key: 'showAudioMenu',
      label: 'Audio Track Selector',
      desc: 'Show language/dub selector when multiple tracks exist.',
    },
    {
      key: 'showSubtitles',
      label: 'Subtitles (CC) Button',
      desc: 'Allow viewers to turn English/Swahili captions on or off.',
    },
    {
      key: 'forceAppOnly',
      label: 'Force App-Only Gate (QR / APK)',
      desc: 'Switch ALL Blogger embeds to show PC QR code / Mobile APK button.',
    },
  ];

  return (
    <section className="rounded-2xl border border-white/10 bg-[#12121A] p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#F41E83]" />
            <h3 className="font-display text-lg font-extrabold text-white">
              Live Remote Embed Player Control
            </h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-300 border border-emerald-400/25">
              <Radio className="h-3 w-3 animate-pulse" />
              Live Sync
            </span>
          </div>
          <p className="text-xs text-zinc-400 max-w-2xl">
            Any change you save here updates <strong className="text-white">every already-embedded</strong>{' '}
            NeliPlay player on Blogger automatically—no need to re-export or re-upload posts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadCurrent()}
            disabled={loading || saving}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Reload</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={loading || saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F41E83] px-4 py-2 text-xs font-bold text-white hover:bg-[#d9146b] disabled:opacity-60 shadow-lg shadow-[#F41E83]/25"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Save Live Changes</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-200">
          <Check className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-8 text-xs text-zinc-400 gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-[#F41E83]" />
          <span>Loading live embed settings...</span>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Toggles Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {toggleItems.map((item) => {
              const checked = Boolean(config[item.key]);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggle(item.key)}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                    checked
                      ? item.key === 'forceAppOnly'
                        ? 'border-amber-400/40 bg-amber-500/10'
                        : 'border-[#F41E83]/40 bg-[#F41E83]/8'
                      : 'border-white/8 bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-bold text-white">{item.label}</p>
                    <p className="text-[11px] leading-snug text-zinc-400">{item.desc}</p>
                  </div>
                  <span
                    className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      checked
                        ? item.key === 'forceAppOnly'
                          ? 'bg-amber-500'
                          : 'bg-[#F41E83]'
                        : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                        checked ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Branding & Notice Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-white/8 pt-4">
            <div className="space-y-2">
              <label className="text-xs font-bold text-zinc-200 block">Player Accent Color</label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, accentColor: hex }))}
                    aria-label={`Use color ${hex}`}
                    className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 ${
                      config.accentColor.toUpperCase() === hex ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <input
                  type="text"
                  value={config.accentColor}
                  onChange={(e) => setConfig((prev) => ({ ...prev, accentColor: e.target.value }))}
                  placeholder="#F41E83"
                  maxLength={7}
                  className="h-7 w-24 rounded-md border border-white/15 bg-black/40 px-2 font-mono text-[11px] text-white outline-none focus:border-[#F41E83]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-zinc-200 block">
                Corner Watermark Label <span className="text-zinc-500 font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={config.watermarkLabel}
                onChange={(e) => setConfig((prev) => ({ ...prev, watermarkLabel: e.target.value }))}
                placeholder="e.g. NeliPlay HD"
                maxLength={24}
                className="w-full h-9 rounded-lg border border-white/12 bg-black/40 px-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-[#F41E83]"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-zinc-200 block">
                Live Player Notice <span className="text-zinc-500 font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={config.customNoticeText}
                onChange={(e) => setConfig((prev) => ({ ...prev, customNoticeText: e.target.value }))}
                placeholder="e.g. New episodes every Friday!"
                maxLength={120}
                className="w-full h-9 rounded-lg border border-white/12 bg-black/40 px-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-[#F41E83]"
              />
            </div>
          </div>

          {config.updatedAt && (
            <p className="text-[11px] text-zinc-500">
              Last updated: {new Date(config.updatedAt).toLocaleString()}
            </p>
          )}
        </div>
      )}
    </section>
  );
};
