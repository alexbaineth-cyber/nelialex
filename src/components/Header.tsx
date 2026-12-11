import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Clapperboard, Download, Film, Globe, Home, LogIn, Radio, Search, Sparkles, Tv } from 'lucide-react';
import { User } from 'firebase/auth';
import { LanguageCode, PageView } from '../types/media';
import { INTERNATIONAL_LANGUAGES, UI_COPY } from '../data/translations';
import { NeliBrandWordmark, NeliLogoMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  activePage: PageView;
  user: User | null;
  savedCount: number;
  onSignIn: () => void;
  onNavigate: (page: PageView) => void;
  onOpenAppDownload: () => void;
  language: LanguageCode;
  detectedCountryName?: string | null;
  onChangeLanguage: (lang: LanguageCode) => void;
}

export const Header: React.FC<HeaderProps> = ({
  activePage,
  user,
  savedCount,
  onSignIn,
  onNavigate,
  onOpenAppDownload,
  language,
  detectedCountryName,
  onChangeLanguage,
}) => {
  const t = UI_COPY[language].nav;
  const myListLabel = UI_COPY[language].saved.myListTab;
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [langMenuOpen]);

  const desktopNavItems: { id: PageView; label: string; badgeCount?: number }[] = [
    { id: 'home', label: t.home },
    { id: 'movies', label: t.movies },
    { id: 'series', label: t.series },
    { id: 'short_drama', label: t.shortDrama },
    { id: 'anime', label: t.anime },
    { id: 'live', label: t.live },
    { id: 'saved', label: myListLabel, badgeCount: savedCount },
  ];

  const mobileNavItems: { id: PageView; label: string; icon: React.ReactNode; badgeCount?: number }[] = [
    { id: 'home', label: t.home, icon: <Home className="h-4.5 w-4.5" /> },
    { id: 'movies', label: t.movies, icon: <Film className="h-4.5 w-4.5" /> },
    { id: 'series', label: t.series, icon: <Tv className="h-4.5 w-4.5" /> },
    { id: 'short_drama', label: 'Shorts', icon: <Clapperboard className="h-4.5 w-4.5" /> },
    { id: 'anime', label: t.anime, icon: <Sparkles className="h-4.5 w-4.5" /> },
    { id: 'live', label: t.live, icon: <Radio className="h-4.5 w-4.5" /> },
    { id: 'saved', label: myListLabel, icon: <Bookmark className="h-4.5 w-4.5" />, badgeCount: savedCount },
  ];

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-40 pt-safe bg-[#0A0A0F]/95 backdrop-blur-md border-b border-white/8 select-none">
        <div className="mx-auto flex h-14 md:h-16 max-w-[1440px] items-center justify-between gap-2 sm:gap-4 lg:gap-6 px-3 sm:px-6 lg:px-10">
          {/* Zone 1: NeliPlay Brand Logo & Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83] rounded-md py-1 min-h-[40px]"
          >
            <NeliLogoMark size={28} className="rounded-lg sm:h-[30px] sm:w-[30px]" />
            <NeliBrandWordmark className="text-lg sm:text-xl" />
          </button>

          {/* Zone 2: Primary Navigation */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-3 lg:gap-5 xl:gap-6 text-xs lg:text-sm font-medium min-w-0"
          >
            {desktopNavItems.map((item) => {
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative inline-flex items-center gap-1.5 py-1.5 whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83] rounded-sm ${
                    isActive ? 'text-white font-semibold' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  {typeof item.badgeCount === 'number' && (
                    <span
                      aria-label={`${item.badgeCount} saved`}
                      className={`inline-flex min-w-[1.25rem] h-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-none font-mono-tabular transition-colors ${
                        isActive
                          ? 'bg-[#F41E83] text-white'
                          : item.badgeCount > 0
                          ? 'bg-[#F41E83]/25 text-[#FF7AB8] border border-[#F41E83]/45'
                          : 'bg-white/10 text-zinc-400'
                      }`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[#F41E83] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Get App, Search, Language Button & User Account */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAppDownload}
              aria-label={language === 'sw' ? 'Pakua App ya Android' : 'Get Android App'}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F41E83]/18 hover:bg-[#F41E83]/30 border border-[#F41E83]/45 h-9 px-2.5 sm:px-3 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83]"
            >
              <Download className="h-4 w-4 text-[#F41E83] shrink-0" />
              <span className="hidden sm:inline">{language === 'sw' ? 'Pakua App' : 'Get App'}</span>
            </button>

            <PWAInstallButton variant="compact" />

            <button
              type="button"
              onClick={() => onNavigate('search')}
              aria-label={t.search}
              className={`inline-flex items-center justify-center rounded-md h-9 w-9 lg:w-auto lg:px-3 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83] ${
                activePage === 'search'
                  ? 'bg-[#F41E83] text-white font-semibold'
                  : 'bg-white/10 text-zinc-200 hover:bg-white/15 hover:text-white'
              }`}
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline lg:ml-2">{t.search}</span>
            </button>

            {/* Header Language Button */}
            <div ref={langMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setLangMenuOpen((prev) => !prev)}
                aria-label={t.languageButton}
                aria-expanded={langMenuOpen}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md h-9 w-9 sm:w-auto sm:px-3 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83] ${
                  langMenuOpen
                    ? 'bg-[#F41E83] text-white font-semibold'
                    : 'bg-white/10 text-zinc-200 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Globe className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">{t.languageButton}</span>
              </button>

              {langMenuOpen && (
                <div
                  role="menu"
                  aria-label={t.languageButton}
                  className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-1.5rem)] max-h-[70dvh] overflow-y-auto rounded-xl border border-white/12 bg-[#14141A]/98 p-1.5 shadow-2xl backdrop-blur-xl z-50"
                >
                  {detectedCountryName && (
                    <div className="mb-1 flex items-center justify-between rounded-lg bg-white/5 px-3 py-1.5 text-[11px] text-zinc-400">
                      <span>Region</span>
                      <span className="font-semibold text-zinc-200 truncate max-w-[130px]">
                        {detectedCountryName}
                      </span>
                    </div>
                  )}
                  {INTERNATIONAL_LANGUAGES.map((lang) => {
                    const active = lang.code === language;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          onChangeLanguage(lang.code);
                          setLangMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs sm:text-sm transition-colors ${
                          active
                            ? 'bg-[#F41E83] text-white font-semibold'
                            : 'text-zinc-200 hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">
                          {lang.nativeName}{' '}
                          <span className={`text-[11px] ${active ? 'text-white/85' : 'text-zinc-400'}`}>
                            · {lang.englishName}
                          </span>
                        </span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {user ? (
              <button
                type="button"
                onClick={() => onNavigate('saved')}
                aria-label={user.displayName || user.email || 'User'}
                className={`inline-flex items-center gap-2 rounded-full p-1 sm:pr-3 text-xs sm:text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                  activePage === 'saved'
                    ? 'bg-[#F41E83]'
                    : 'bg-white/10 hover:bg-white/15 border border-white/15'
                }`}
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User'}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F41E83] text-white text-xs font-bold">
                    {(user.displayName || user.email || 'U')[0].toUpperCase()}
                  </span>
                )}
                <span className="hidden sm:inline max-w-[96px] lg:max-w-[120px] truncate">
                  {user.displayName || user.email?.split('@')[0] || 'User'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 rounded-md bg-white text-[#0A0A0F] hover:bg-zinc-200 px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 min-h-[36px] transition-colors"
              >
                <LogIn className="h-4 w-4 shrink-0" />
                <span>{t.signIn}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 pb-safe border-t border-white/10 bg-[#0A0A0F]/95 backdrop-blur-md select-none"
      >
        <div className="grid grid-cols-7 h-[60px] items-center px-1">
          {mobileNavItems.map((item) => {
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative flex flex-col items-center justify-center min-h-[44px] min-w-[40px] px-0.5 rounded-md transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83] ${
                  isActive ? 'text-[#F41E83]' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  {item.icon}
                  {typeof item.badgeCount === 'number' && (
                    <span
                      className={`absolute -top-1.5 -right-2.5 min-w-[1rem] h-4 px-1 rounded-full text-[9px] font-bold leading-4 font-mono-tabular ${
                        isActive
                          ? 'bg-[#F41E83] text-white'
                          : item.badgeCount > 0
                          ? 'bg-[#F41E83] text-white'
                          : 'bg-white/15 text-zinc-300'
                      }`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 text-[10px] leading-tight font-medium tracking-tight truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
