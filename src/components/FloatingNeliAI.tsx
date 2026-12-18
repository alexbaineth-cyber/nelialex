import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Film,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { LanguageCode } from '../types/media';
import { useViewerRegion } from '../lib/regionContext';

export interface AiRecommendedCard {
  id: string;
  contentId: string;
  watchId: string;
  shareId: string;
  title: string;
  originalTitle?: string | null;
  year: number;
  country: string;
  language: string;
  swahiliNarrated?: boolean;
  isDualAudio?: boolean;
  contentType: string;
  genres: string[];
  episodesCount?: number | null;
  image?: string | null;
  rating: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  recommendations?: AiRecommendedCard[];
  ollamaConnected?: boolean;
  model?: string | null;
  offlineNotice?: string | null;
  createdAt: number;
}

interface OllamaStatusResponse {
  connected: boolean;
  model: string | null;
  availableModels: string[];
  reason: string;
}

interface FloatingNeliAIProps {
  language: LanguageCode;
  avoidBottomRight?: boolean;
  onSelectRecommendation: (card: AiRecommendedCard) => void;
}

const SESSION_KEY = 'neliplay_ai_chat_history_v1';

const QUICK_PROMPTS_EN = [
  'Recommend action movies',
  'Show Chinese movies',
  'Spider-Man versions on NeliPlay',
  'Swahili narrated movies',
  'New 2026 short dramas',
];

const QUICK_PROMPTS_SW = [
  'Pendekeza filamu za mapigano',
  'Nionyeshe filamu za Kichina',
  'Matoleo ya Spider-Man',
  'Filamu za Kiswahili',
  'Tamthilia fupi mpya',
];

function buildInitialGreeting(lang: 'en' | 'sw'): ChatMessage {
  return {
    id: 'welcome',
    role: 'assistant',
    content:
      lang === 'sw'
        ? 'Karibu NeliPlay AI! Uliza kuhusu filamu, tamthilia fupi, anime, au tafsiri za Kiswahili zilizopo kwenye orodha yetu.'
        : 'Hi! Ask me for movies, Chinese dramas, anime, Swahili-narrated titles, or genres on NeliPlay.',
    createdAt: Date.now(),
  };
}

export const FloatingNeliAI: React.FC<FloatingNeliAIProps> = ({
  language,
  avoidBottomRight = false,
  onSelectRecommendation,
}) => {
  const { isSwahiliPriorityRegion } = useViewerRegion();
  const defaultChatLang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';
  const [chatLang, setChatLang] = useState<'en' | 'sw'>(defaultChatLang);
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatusResponse | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = window.sessionStorage.getItem(SESSION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as ChatMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return [buildInitialGreeting(defaultChatLang)];
  });

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(messages.slice(-24)));
    } catch {
      // Ignore storage error
    }
  }, [messages]);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status');
      if (res.ok) {
        const data = (await res.json()) as OllamaStatusResponse;
        setOllamaStatus(data);
      }
    } catch {
      setOllamaStatus({
        connected: false,
        model: null,
        availableModels: [],
        reason: 'Could not reach AI status endpoint',
      });
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    fetchStatus();
    const t = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => window.clearTimeout(t);
  }, [fetchStatus, isOpen]);

  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [isOpen, isSending, messages]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleResetChat = () => {
    abortRef.current?.abort();
    setIsSending(false);
    setMessages([buildInitialGreeting(chatLang)]);
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: Date.now(),
    };

    const nextHistory = [...messages.filter((m) => m.id !== 'welcome'), userMsg].slice(-6);
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsSending(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          language: chatLang,
          history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        reply?: string;
        recommendations?: AiRecommendedCard[];
        ollamaConnected?: boolean;
        model?: string | null;
        offlineNotice?: string | null;
      };

      setOllamaStatus((prev) => ({
        connected: Boolean(data.ollamaConnected),
        model: data.model ?? null,
        availableModels: prev?.availableModels || [],
        reason:
          data.offlineNotice ||
          (data.ollamaConnected ? `Connected (${data.model || 'Ollama'})` : 'Ollama offline'),
      }));

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content:
            data.reply ||
            (chatLang === 'sw'
              ? 'Imeshindikana kupata jibu.'
              : 'Unable to get a response right now.'),
          recommendations: Array.isArray(data.recommendations) ? data.recommendations : [],
          ollamaConnected: data.ollamaConnected,
          model: data.model,
          offlineNotice: data.offlineNotice,
          createdAt: Date.now(),
        },
      ]);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content:
            chatLang === 'sw'
              ? 'Tatizo la mtandao limetokea wakati wa kuwasiliana na NeliPlay AI.'
              : 'Network error while reaching NeliPlay AI. Please try again.',
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const quickPrompts = chatLang === 'sw' ? QUICK_PROMPTS_SW : QUICK_PROMPTS_EN;
  const anchorSideClass = avoidBottomRight
    ? 'left-3 sm:left-5'
    : 'right-3 sm:right-5';

  if (!isOpen) {
    return (
      <div
        className={`fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-5 ${anchorSideClass} z-30 select-none`}
      >
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open NeliPlay AI"
          className="group flex items-center gap-2 rounded-xl border border-[#F41E83]/45 bg-[#121218]/95 hover:bg-[#191922] px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-[0_14px_34px_rgba(0,0,0,0.75)] backdrop-blur-xl transition-all hover:border-[#F41E83]"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F41E83] text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </span>
          <span className="tracking-tight">NeliPlay AI</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="NeliPlay AI Assistant"
      className={`fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5 ${anchorSideClass} z-40 flex flex-col overflow-hidden rounded-xl border border-white/15 bg-[#111117]/98 text-zinc-100 shadow-[0_24px_70px_rgba(0,0,0,0.92)] backdrop-blur-xl transition-all duration-200 ${
        isExpanded
          ? 'w-[calc(100vw-1.5rem)] sm:w-[540px] h-[min(640px,80dvh)]'
          : 'w-[calc(100vw-1.5rem)] sm:w-[376px] h-[min(490px,74dvh)]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#171720] px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F41E83] text-white">
            <Bot className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-bold text-white truncate">NeliPlay AI</h2>
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  ollamaStatus?.connected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
                title={ollamaStatus?.reason || 'Checking Ollama status'}
              />
            </div>
            <p className="text-[11px] text-zinc-400 truncate">
              {ollamaStatus === null
                ? 'Checking Ollama...'
                : ollamaStatus.connected
                ? `Ollama · ${ollamaStatus.model || 'Ready'}`
                : 'Ollama Offline · Catalog Index'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setChatLang((prev) => (prev === 'sw' ? 'en' : 'sw'))}
            title="Switch AI language (EN / SW)"
            className="rounded-md border border-white/15 bg-white/5 hover:bg-white/15 px-2 py-1 text-[11px] font-semibold text-zinc-200 transition-colors"
          >
            {chatLang === 'sw' ? 'SW' : 'EN'}
          </button>
          <button
            type="button"
            onClick={handleResetChat}
            aria-label="Reset conversation"
            title="Reset conversation"
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-label={isExpanded ? 'Compact size' : 'Expand chat'}
            title={isExpanded ? 'Compact size' : 'Expand chat'}
            className="hidden sm:flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white transition-colors"
          >
            {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="Close NeliPlay AI"
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Honest Offline Banner when Ollama isn't running */}
      {ollamaStatus && !ollamaStatus.connected && (
        <div className="border-b border-amber-500/20 bg-amber-500/10 px-3.5 py-2 text-[11px] leading-snug text-amber-200">
          {chatLang === 'sw'
            ? 'Ollama AI haipo hewani kwenye seva hii. Majibu yanatumia orodha halisi ya NeliPlay pekee.'
            : 'Ollama runtime is offline on this host. Recommendations are served directly from NeliPlay’s verified catalog index.'}
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[90%] rounded-xl px-3 py-2 text-xs sm:text-[13px] leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-[#F41E83] text-white font-medium'
                  : 'bg-[#1B1B24] border border-white/10 text-zinc-200'
              }`}
            >
              {msg.content}
            </div>

            {msg.recommendations && msg.recommendations.length > 0 && (
              <div className="mt-2 w-full space-y-1.5">
                {msg.recommendations.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      onSelectRecommendation(card);
                      setIsOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg border border-white/10 bg-[#171720] hover:border-[#F41E83]/60 hover:bg-[#1E1E2A] p-2 text-left transition-colors"
                  >
                    <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded bg-[#232330]">
                      {card.image ? (
                        <img
                          src={card.image}
                          alt={card.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-500">
                          <Film className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{card.title}</p>
                      {card.originalTitle && card.originalTitle !== card.title && (
                        <p className="text-[11px] text-zinc-400 truncate">{card.originalTitle}</p>
                      )}
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                        <span className="inline-flex items-center gap-0.5 text-amber-400 font-semibold">
                          <Star className="h-2.5 w-2.5 fill-amber-400" />
                          {Number(card.rating || 7.5).toFixed(1)}
                        </span>
                        <span>·</span>
                        <span>{card.year}</span>
                        <span>·</span>
                        <span className="truncate max-w-[110px]">
                          {card.isDualAudio
                            ? isSwahiliPriorityRegion
                              ? 'Swahili'
                              : 'Dual Audio'
                            : card.swahiliNarrated
                            ? 'Swahili Narrated'
                            : card.language}
                        </span>
                        {card.episodesCount ? (
                          <>
                            <span>·</span>
                            <span>{card.episodesCount} eps</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {isSending && (
          <div className="flex items-start">
            <div className="rounded-xl border border-white/10 bg-[#1B1B24] px-3 py-2 text-xs text-zinc-400">
              {chatLang === 'sw' ? 'NeliPlay AI inatafuta...' : 'Searching NeliPlay catalog...'}
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Quick Prompts */}
      <div className="flex gap-1.5 overflow-x-auto border-t border-white/8 bg-[#14141C] px-3 py-2 no-scrollbar">
        {quickPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={isSending}
            onClick={() => sendMessage(prompt)}
            className="shrink-0 rounded-md border border-white/12 bg-white/5 hover:bg-white/15 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition-colors disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="flex items-center gap-2 border-t border-white/10 bg-[#171720] p-2.5"
      >
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            chatLang === 'sw'
              ? 'Uliza filamu, tamthilia, au aina...'
              : 'Ask for movies, genres, Chinese, Swahili...'
          }
          className="flex-1 rounded-lg border border-white/12 bg-[#0D0D12] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
        />
        <button
          type="submit"
          disabled={!input.trim() || isSending}
          aria-label="Send message"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F41E83] hover:bg-[#e01977] text-white transition-colors disabled:opacity-45"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </aside>
  );
};
