import { LanguageCode } from '../types/media';

export interface InternationalLanguageMeta {
  code: LanguageCode;
  nativeName: string;
  englishName: string;
  regionHint: string;
  dir?: 'ltr' | 'rtl';
}

export const INTERNATIONAL_LANGUAGES: InternationalLanguageMeta[] = [
  { code: 'en', nativeName: 'English', englishName: 'English', regionHint: 'Default' },
  { code: 'sw', nativeName: 'Kiswahili', englishName: 'Swahili', regionHint: 'East Africa' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', regionHint: 'Europe & Africa' },
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', regionHint: 'Spain & Americas' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', regionHint: 'Brazil & Lusophone' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', regionHint: 'MENA', dir: 'rtl' },
  { code: 'zh', nativeName: '中文', englishName: 'Chinese', regionHint: 'China & Asia' },
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', regionHint: 'India' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean', regionHint: 'South Korea' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', regionHint: 'DACH' },
];

export interface UiDictionary {
  nav: {
    home: string;
    movies: string;
    series: string;
    anime: string;
    shortDrama: string;
    cast: string;
    live: string;
    saved: string;
    search: string;
    signIn: string;
    languageButton: string;
  };
  hero: {
    watchNow: string;
    addToList: string;
    inMyList: string;
    details: string;
    movie: string;
    series: string;
    anime: string;
    shortDrama: string;
  };
  sections: {
    continueWatching: string;
    newMovies: string;
    popularSeries: string;
    mostWatched: string;
    topOfWeek: string;
    actionThriller: string;
    swahiliNarrated: string;
    anime: string;
    shortDramas: string;
    recentlyAdded: string;
    recommended: string;
    liveChannels: string;
    browseByCountry: string;
    seeAll: string;
  };
  catalog: {
    moviesTitle: string;
    seriesTitle: string;
    animeTitle: string;
    shortDramaTitle: string;
    searchMoviesPlaceholder: string;
    searchSeriesPlaceholder: string;
    searchAnimePlaceholder: string;
    searchShortDramaPlaceholder: string;
    allGenres: string;
    allCountries: string;
    allYears: string;
    allAudio: string;
    swahiliNarratedOnly: string;
    originalAudioOnly: string;
    dualAudioOnly: string;
    titlesAvailable: string;
    noMatches: string;
    clearFilters: string;
    countryLabel: string;
    genreLabel: string;
    yearLabel: string;
    audioLabel: string;
    loadMore: string;
    loadingMore: string;
  };
  search: {
    title: string;
    placeholder: string;
    all: string;
    movies: string;
    series: string;
    anime: string;
    shortDramas: string;
    cast: string;
    liveTv: string;
    resultsFound: string;
    emptyTitle: string;
    emptySubtitle: string;
    popularTopics: string;
  };
  live: {
    title: string;
    subtitle: string;
    channelsHeader: string;
    moreChannels: string;
    nowPlaying: string;
    upNext: string;
    liveBadge: string;
    viewersWatching: string;
    description: string;
    backToChannels: string;
    shareChannel: string;
  };
  saved: {
    title: string;
    myListTab: string;
    historyTab: string;
    downloadsTab: string;
    settingsTab: string;
    emptyList: string;
    emptyListHint: string;
    emptyHistory: string;
    emptyDownloads: string;
    clearHistory: string;
    languageLabel: string;
    languageHint: string;
    playbackPrefs: string;
    exploreMovies: string;
    signOut: string;
  };
  details: {
    watchNow: string;
    addToList: string;
    savedInList: string;
    download: string;
    downloadAllEpisodes: string;
    downloaded: string;
    share: string;
    embed: string;
    back: string;
    cast: string;
    synopsis: string;
    episodes: string;
    season: string;
    infoHeader: string;
    titleLabel: string;
    countryLabel: string;
    genreLabel: string;
    yearLabel: string;
    languageLabel: string;
    durationLabel: string;
    similar: string;
    votes: string;
    swahiliNarratedTag: string;
    playEpisode: string;
  };
  player: {
    quality: string;
    speed: string;
    subtitles: string;
    audioVersion: string;
    off: string;
    swahili: string;
    english: string;
    episodes: string;
    close: string;
    playingEpisode: string;
    chooseAudioTitle: string;
    chooseAudioSubtitle: string;
    playMainLanguage: string;
    playSwahiliLanguage: string;
  };
  cast: {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    allCategories: string;
    playableHere: string;
    filmography: string;
    biography: string;
    origin: string;
    watchOnNeliPlay: string;
    backToCast: string;
    noActors: string;
    titlesCount: string;
  };
}

const EN_COPY: UiDictionary = {
  nav: {
    home: 'Home',
    movies: 'Movies',
    series: 'Series',
    anime: 'Anime',
    shortDrama: 'Short Dramas',
    cast: 'Cast',
    live: 'Live TV',
    saved: 'Account',
    search: 'Search',
    signIn: 'Sign in',
    languageButton: 'Language',
  },
  hero: {
    watchNow: 'Watch Now',
    addToList: 'My List',
    inMyList: 'In My List',
    details: 'Details',
    movie: 'Movie',
    series: 'Series',
    anime: 'Anime',
    shortDrama: 'Short Drama',
  },
  sections: {
    continueWatching: 'Continue Watching',
    newMovies: 'New Movies',
    popularSeries: 'Popular Series',
    mostWatched: 'Most Watched',
    topOfWeek: 'Top of the Week',
    actionThriller: 'Action & Thriller',
    swahiliNarrated: 'Swahili Narrated',
    anime: 'Anime',
    shortDramas: 'Short Dramas',
    recentlyAdded: 'Recently Added',
    recommended: 'Recommended For You',
    liveChannels: 'Live TV Channels',
    browseByCountry: 'Browse by Country',
    seeAll: 'See All',
  },
  catalog: {
    moviesTitle: 'Movies',
    seriesTitle: 'Series',
    animeTitle: 'Anime',
    shortDramaTitle: 'Short Dramas',
    searchMoviesPlaceholder: 'Search title, Content ID, country...',
    searchSeriesPlaceholder: 'Search series, Content ID, country...',
    searchAnimePlaceholder: 'Search anime, donghua, genres...',
    searchShortDramaPlaceholder: 'Search vertical short dramas...',
    allGenres: 'All Genres',
    allCountries: 'All Countries',
    allYears: 'All Years',
    allAudio: 'All Audio',
    swahiliNarratedOnly: 'Swahili Narrated',
    originalAudioOnly: 'Original / English',
    dualAudioOnly: 'Dual Audio (Main + SW)',
    titlesAvailable: 'titles available',
    noMatches: 'No titles match your filters',
    clearFilters: 'Reset Filters',
    countryLabel: 'Country',
    genreLabel: 'Genre',
    yearLabel: 'Year',
    audioLabel: 'Audio',
    loadMore: 'Load More',
    loadingMore: 'Loading...',
  },
  search: {
    title: 'Search NeliPlay',
    placeholder: 'Search movies, short dramas, anime, countries, Content ID, or Live TV...',
    all: 'All',
    movies: 'Movies',
    series: 'Series',
    anime: 'Anime',
    shortDramas: 'Short Dramas',
    cast: 'Cast',
    liveTv: 'Live TV',
    resultsFound: 'results found',
    emptyTitle: 'No matches found',
    emptySubtitle: 'Try another title, country, genre, year, Content ID, or Watch ID.',
    popularTopics: 'Popular Searches',
  },
  live: {
    title: 'Live TV',
    subtitle: 'Pick any live channel from the directory to open its broadcast watch page.',
    channelsHeader: 'Live Channels',
    moreChannels: 'More Live Channels',
    nowPlaying: 'On Now',
    upNext: 'Up Next',
    liveBadge: 'LIVE',
    viewersWatching: 'watching',
    description: 'About this broadcast',
    backToChannels: 'All Live Channels',
    shareChannel: 'Share',
  },
  saved: {
    title: 'My Account',
    myListTab: 'My List',
    historyTab: 'Watch History',
    downloadsTab: 'Downloads',
    settingsTab: 'Settings',
    emptyList: 'Your watchlist is empty',
    emptyListHint: 'Save movies and series to return to them anytime.',
    emptyHistory: 'No watch history yet.',
    emptyDownloads: 'No offline downloads saved yet.',
    clearHistory: 'Clear History',
    languageLabel: 'Display Language',
    languageHint: 'Choose your preferred interface language across 10 major international languages.',
    playbackPrefs: 'Playback Preferences',
    exploreMovies: 'Explore Movies',
    signOut: 'Sign Out',
  },
  details: {
    watchNow: 'Watch Now',
    addToList: 'My List',
    savedInList: 'In My List',
    download: 'Download',
    downloadAllEpisodes: 'Download All Episodes',
    downloaded: 'Saved Offline',
    share: 'Share',
    embed: 'Embed',
    back: 'Back',
    cast: 'Cast',
    synopsis: 'Synopsis',
    episodes: 'Episodes',
    season: 'Season',
    infoHeader: 'Title Information',
    titleLabel: 'Title',
    countryLabel: 'Country',
    genreLabel: 'Genre',
    yearLabel: 'Year',
    languageLabel: 'Language',
    durationLabel: 'Duration',
    similar: 'More Like This',
    votes: 'votes',
    swahiliNarratedTag: 'Swahili Narrated',
    playEpisode: 'Play',
  },
  player: {
    quality: 'Quality',
    speed: 'Speed',
    subtitles: 'Subtitles (CC)',
    audioVersion: 'Audio Version',
    off: 'Off',
    swahili: 'Swahili',
    english: 'English',
    episodes: 'Episodes',
    close: 'Close',
    playingEpisode: 'Episode',
    chooseAudioTitle: 'Select Audio Language',
    chooseAudioSubtitle: 'This title is available in both Original/Main Language and Swahili Narrated.',
    playMainLanguage: 'Play in Main Language',
    playSwahiliLanguage: 'Play in Swahili (Narrated)',
  },
  cast: {
    title: 'Cast & Stars',
    subtitle: 'Browse actors, actresses, directors, and voice talent by category and jump straight into their playable NeliPlay titles.',
    searchPlaceholder: 'Search actor, director, or movie star...',
    allCategories: 'All Cast',
    playableHere: 'Playable on NeliPlay',
    filmography: 'Movies & Series',
    biography: 'Biography',
    origin: 'Origin',
    watchOnNeliPlay: 'Available to Stream on NeliPlay',
    backToCast: 'Back to Cast',
    noActors: 'No cast members matched your filter',
    titlesCount: 'titles',
  },
};

const SW_COPY: UiDictionary = {
  nav: {
    home: 'Nyumbani',
    movies: 'Filamu',
    series: 'Mfululizo',
    anime: 'Anime',
    shortDrama: 'Short Dramas',
    cast: 'Waigizaji',
    live: 'Live TV',
    saved: 'Akaunti',
    search: 'Tafuta',
    signIn: 'Ingia',
    languageButton: 'Lugha',
  },
  hero: {
    watchNow: 'Tazama Sasa',
    addToList: 'Orodha Yangu',
    inMyList: 'Katika Orodha',
    details: 'Maelezo',
    movie: 'Filamu',
    series: 'Mfululizo',
    anime: 'Anime',
    shortDrama: 'Short Drama',
  },
  sections: {
    continueWatching: 'Inaendelea Kuangalia',
    newMovies: 'Filamu Mpya',
    popularSeries: 'Mfululizo Maarufu',
    mostWatched: 'Zilizotazamwa Sana',
    topOfWeek: 'Bora za Wiki',
    actionThriller: 'Action na Kusisimua',
    swahiliNarrated: 'Swahili Narrated',
    anime: 'Anime',
    shortDramas: 'Short Dramas',
    recentlyAdded: 'Zilizoongezwa Hivi Karibuni',
    recommended: 'Zilizopendekezwa Kwako Leo',
    liveChannels: 'Vituo vya Live TV',
    browseByCountry: 'Chagua kwa Nchi',
    seeAll: 'Tazama Zote',
  },
  catalog: {
    moviesTitle: 'Filamu',
    seriesTitle: 'Mfululizo (Series)',
    animeTitle: 'Anime',
    shortDramaTitle: 'Short Dramas',
    searchMoviesPlaceholder: 'Tafuta filamu, Content ID, nchi...',
    searchSeriesPlaceholder: 'Tafuta mfululizo, Content ID, nchi...',
    searchAnimePlaceholder: 'Tafuta anime, donghua, aina...',
    searchShortDramaPlaceholder: 'Tafuta short dramas fupi...',
    allGenres: 'Aina Zote',
    allCountries: 'Nchi Zote',
    allYears: 'Miaka Yote',
    allAudio: 'Sauti Zote',
    swahiliNarratedOnly: 'Swahili Narrated',
    originalAudioOnly: 'Lugha Asili / English',
    dualAudioOnly: 'Lugha Mbili (Main + SW)',
    titlesAvailable: 'zinapatikana',
    noMatches: 'Hakuna matokeo yaliyopatikana',
    clearFilters: 'Futa Vichujio',
    countryLabel: 'Nchi',
    genreLabel: 'Aina',
    yearLabel: 'Mwaka',
    audioLabel: 'Sauti',
    loadMore: 'Pakia Zaidi',
    loadingMore: 'Inapakia...',
  },
  search: {
    title: 'Tafuta NeliPlay',
    placeholder: 'Tafuta filamu, short dramas, anime, nchi, Content ID, au Live TV...',
    all: 'Zote',
    movies: 'Filamu',
    series: 'Mfululizo',
    anime: 'Anime',
    shortDramas: 'Short Dramas',
    cast: 'Wachezaji',
    liveTv: 'Live TV',
    resultsFound: 'matokeo',
    emptyTitle: 'Haijapatikana',
    emptySubtitle: 'Jaribu jina jingine, nchi, aina, mwaka au Content ID.',
    popularTopics: 'Utafutaji Maarufu',
  },
  live: {
    title: 'Live TV',
    subtitle: 'Chagua kituo chochote kwenye orodha kufungua ukurasa wake wa kutazama.',
    channelsHeader: 'Vituo vya TV',
    moreChannels: 'Vituo Vingine Live',
    nowPlaying: 'Inaendelea Sasa',
    upNext: 'Ifuatayo',
    liveBadge: 'LIVE',
    viewersWatching: 'wanatazama',
    description: 'Kuhusu kituo hiki',
    backToChannels: 'Vituo Vyote',
    shareChannel: 'Shiriki',
  },
  saved: {
    title: 'Akaunti Yangu',
    myListTab: 'Orodha Yangu',
    historyTab: 'Historia',
    downloadsTab: 'Zilizopakuliwa',
    settingsTab: 'Mipangilio',
    emptyList: 'Orodha yako bado ni tupu',
    emptyListHint: 'Hifadhi filamu au mfululizo unaopenda ili uitazame kwa urahisi.',
    emptyHistory: 'Bado hujaanza kutazama filamu yoyote.',
    emptyDownloads: 'Hakuna vipakuliwa kwa sasa.',
    clearHistory: 'Futa Historia',
    languageLabel: 'Lugha ya Programu',
    languageHint: 'Chagua lugha unayopendelea kati ya lugha 10 kuu za kimataifa.',
    playbackPrefs: 'Mipangilio ya Video',
    exploreMovies: 'Gundua Filamu',
    signOut: 'Toka',
  },
  details: {
    watchNow: 'Tazama Sasa',
    addToList: 'Orodha Yangu',
    savedInList: 'Katika Orodha',
    download: 'Pakua',
    downloadAllEpisodes: 'Pakua Vipindi Vyote',
    downloaded: 'Imepakuliwa',
    share: 'Shiriki',
    embed: 'Weka Kwenye Tovuti',
    back: 'Rudi Nyuma',
    cast: 'Wachezaji',
    synopsis: 'Muhtasari',
    episodes: 'Vipindi',
    season: 'Msimu',
    infoHeader: 'Taarifa za Filamu',
    titleLabel: 'Jina',
    countryLabel: 'Nchi',
    genreLabel: 'Aina',
    yearLabel: 'Mwaka',
    languageLabel: 'Lugha',
    durationLabel: 'Muda',
    similar: 'Zinazofanana',
    votes: 'kura',
    swahiliNarratedTag: 'Swahili Narrated',
    playEpisode: 'Tazama',
  },
  player: {
    quality: 'Ubora',
    speed: 'Kasi',
    subtitles: 'Manukuu (CC)',
    audioVersion: 'Toleo la Sauti',
    off: 'Zima',
    swahili: 'Kiswahili',
    english: 'English',
    episodes: 'Vipindi',
    close: 'Funga',
    playingEpisode: 'Kipindi',
    chooseAudioTitle: 'Chagua Lugha ya Kucheza',
    chooseAudioSubtitle: 'Filamu hii ina toleo la Lugha Asili/Kiingereza na toleo la Kiswahili.',
    playMainLanguage: 'Cheza kwa Lugha Kuu',
    playSwahiliLanguage: 'Cheza kwa Kiswahili',
  },
  cast: {
    title: 'Waigizaji & Mastaa',
    subtitle: 'Chagua kundi la waigizaji, waongozaji na wasanii wa sauti kisha utazame filamu na tamthilia zao moja kwa moja kwenye NeliPlay.',
    searchPlaceholder: 'Tafuta jina la muigizaji au muongozaji...',
    allCategories: 'Waigizaji Wote',
    playableHere: 'Zinapatikana NeliPlay',
    filmography: 'Filamu & Tamthilia',
    biography: 'Wasifu',
    origin: 'Asili',
    watchOnNeliPlay: 'Tazama Moja kwa Moja NeliPlay',
    backToCast: 'Rudi kwa Waigizaji',
    noActors: 'Hakuna muigizaji aliyepatikana kwa kigezo hiki',
    titlesCount: 'kazi',
  },
};

function createIntlCopy(
  overrides: Partial<{
    nav: Partial<UiDictionary['nav']>;
    hero: Partial<UiDictionary['hero']>;
    sections: Partial<UiDictionary['sections']>;
    saved: Partial<UiDictionary['saved']>;
    details: Partial<UiDictionary['details']>;
    player: Partial<UiDictionary['player']>;
    cast: Partial<UiDictionary['cast']>;
  }>
): UiDictionary {
  return {
    ...EN_COPY,
    nav: { ...EN_COPY.nav, ...overrides.nav },
    hero: { ...EN_COPY.hero, ...overrides.hero },
    sections: { ...EN_COPY.sections, ...overrides.sections },
    saved: { ...EN_COPY.saved, ...overrides.saved },
    details: { ...EN_COPY.details, ...overrides.details },
    player: { ...EN_COPY.player, ...overrides.player },
    cast: { ...EN_COPY.cast, ...overrides.cast },
  };
}

export const UI_COPY: Record<LanguageCode, UiDictionary> = {
  en: EN_COPY,
  sw: SW_COPY,
  fr: createIntlCopy({
    nav: { home: 'Accueil', movies: 'Films', series: 'Séries', cast: 'Acteurs', live: 'TV en direct', saved: 'Compte', search: 'Rechercher', signIn: 'Connexion', languageButton: 'Langue' },
    hero: { watchNow: 'Regarder', addToList: 'Ma liste', inMyList: 'Dans ma liste', details: 'Détails', movie: 'Film', series: 'Série' },
    sections: { continueWatching: 'Reprendre', newMovies: 'Nouveaux films', popularSeries: 'Séries populaires', mostWatched: 'Les plus vus', topOfWeek: 'Top de la semaine', liveChannels: 'Chaînes TV', browseByCountry: 'Par pays', seeAll: 'Tout voir' },
    saved: { title: 'Mon compte', myListTab: 'Ma liste', historyTab: 'Historique', downloadsTab: 'Téléchargements', settingsTab: 'Paramètres', languageLabel: 'Langue d’affichage', signOut: 'Déconnexion' },
    details: { watchNow: 'Regarder', back: 'Retour', synopsis: 'Synopsis', cast: 'Distribution', episodes: 'Épisodes', similar: 'Titres similaires', share: 'Partager', embed: 'Intégrer' },
    player: { chooseAudioTitle: 'Choisir la langue audio', playMainLanguage: 'Lire en langue principale', playSwahiliLanguage: 'Lire en swahili' },
  }),
  es: createIntlCopy({
    nav: { home: 'Inicio', movies: 'Películas', series: 'Series', cast: 'Reparto', live: 'TV en vivo', saved: 'Cuenta', search: 'Buscar', signIn: 'Iniciar sesión', languageButton: 'Idioma' },
    hero: { watchNow: 'Ver ahora', addToList: 'Mi lista', inMyList: 'En mi lista', details: 'Detalles', movie: 'Película', series: 'Serie' },
    sections: { continueWatching: 'Seguir viendo', newMovies: 'Películas nuevas', popularSeries: 'Series populares', mostWatched: 'Más vistas', topOfWeek: 'Top de la semana', liveChannels: 'Canales en vivo', browseByCountry: 'Por país', seeAll: 'Ver todo' },
    saved: { title: 'Mi cuenta', myListTab: 'Mi lista', historyTab: 'Historial', downloadsTab: 'Descargas', settingsTab: 'Ajustes', languageLabel: 'Idioma', signOut: 'Cerrar sesión' },
    details: { watchNow: 'Ver ahora', back: 'Volver', synopsis: 'Sinopsis', cast: 'Reparto', episodes: 'Episodios', similar: 'Similares', share: 'Compartir', embed: 'Insertar' },
    player: { chooseAudioTitle: 'Seleccionar idioma de audio', playMainLanguage: 'Reproducir en idioma principal', playSwahiliLanguage: 'Reproducir en suajili' },
  }),
  pt: createIntlCopy({
    nav: { home: 'Início', movies: 'Filmes', series: 'Séries', cast: 'Elenco', live: 'TV ao vivo', saved: 'Conta', search: 'Pesquisar', signIn: 'Entrar', languageButton: 'Idioma' },
    hero: { watchNow: 'Assistir', addToList: 'Minha lista', inMyList: 'Na lista', details: 'Detalhes', movie: 'Filme', series: 'Série' },
    sections: { continueWatching: 'Continuar assistindo', newMovies: 'Filmes novos', popularSeries: 'Séries populares', mostWatched: 'Mais assistidos', topOfWeek: 'Top da semana', liveChannels: 'TV ao vivo', browseByCountry: 'Por país', seeAll: 'Ver tudo' },
    saved: { title: 'Minha conta', myListTab: 'Minha lista', historyTab: 'Histórico', downloadsTab: 'Downloads', settingsTab: 'Configurações', languageLabel: 'Idioma', signOut: 'Sair' },
    details: { watchNow: 'Assistir', back: 'Voltar', synopsis: 'Sinopse', cast: 'Elenco', episodes: 'Episódios', similar: 'Semelhantes', share: 'Compartilhar', embed: 'Incorporar' },
    player: { chooseAudioTitle: 'Selecionar idioma do áudio', playMainLanguage: 'Reproduzir no idioma principal', playSwahiliLanguage: 'Reproduzir em suaíli' },
  }),
  ar: createIntlCopy({
    nav: { home: 'الرئيسية', movies: 'أفلام', series: 'مسلسلات', cast: 'الممثلون', live: 'بث مباشر', saved: 'الحساب', search: 'بحث', signIn: 'تسجيل الدخول', languageButton: 'اللغة' },
    hero: { watchNow: 'شاهد الآن', addToList: 'قائمتي', inMyList: 'في قائمتي', details: 'التفاصيل', movie: 'فيلم', series: 'مسلسل' },
    sections: { continueWatching: 'متابعة المشاهدة', newMovies: 'أفلام جديدة', popularSeries: 'مسلسلات شائعة', mostWatched: 'الأكثر مشاهدة', topOfWeek: 'الأفضل هذا الأسبوع', liveChannels: 'قنوات البث المباشر', browseByCountry: 'تصفح حسب الدولة', seeAll: 'عرض الكل' },
    saved: { title: 'حسابي', myListTab: 'قائمتي', historyTab: 'السجل', downloadsTab: 'التنزيلات', settingsTab: 'الإعدادات', languageLabel: 'لغة العرض', signOut: 'تسجيل الخروج' },
    details: { watchNow: 'شاهد الآن', back: 'رجوع', synopsis: 'القصة', cast: 'طاقم العمل', episodes: 'الحلقات', similar: 'عناوين مشابهة', share: 'مشاركة', embed: 'تضمين' },
    player: { chooseAudioTitle: 'اختر لغة الصوت', playMainLanguage: 'التشغيل باللغة الأساسية', playSwahiliLanguage: 'التشغيل بالسواحلية' },
  }),
  zh: createIntlCopy({
    nav: { home: '首页', movies: '电影', series: '剧集', cast: '演员表', live: '直播电视', saved: '账户', search: '搜索', signIn: '登录', languageButton: '语言' },
    hero: { watchNow: '立即观看', addToList: '我的片单', inMyList: '已收藏', details: '详情', movie: '电影', series: '剧集' },
    sections: { continueWatching: '继续观看', newMovies: '最新电影', popularSeries: '热门剧集', mostWatched: '最多观看', topOfWeek: '本周精选', liveChannels: '直播频道', browseByCountry: '按国家浏览', seeAll: '查看全部' },
    saved: { title: '我的账户', myListTab: '我的片单', historyTab: '观看历史', downloadsTab: '离线缓存', settingsTab: '设置', languageLabel: '显示语言', signOut: '退出登录' },
    details: { watchNow: '立即观看', back: '返回', synopsis: '剧情简介', cast: '演员表', episodes: '剧集列表', similar: '更多推荐', share: '分享', embed: '嵌入' },
    player: { chooseAudioTitle: '选择配音语言', playMainLanguage: '使用主语言播放', playSwahiliLanguage: '使用斯瓦希里语配音播放' },
  }),
  hi: createIntlCopy({
    nav: { home: 'होम', movies: 'फ़िल्में', series: 'सीरीज़', cast: 'कलाकार', live: 'लाइव टीवी', saved: 'खाता', search: 'खोजें', signIn: 'साइन इन', languageButton: 'भाषा' },
    hero: { watchNow: 'अभी देखें', addToList: 'मेरी सूची', inMyList: 'सूची में', details: 'विवरण', movie: 'फ़िल्म', series: 'सीरीज़' },
    sections: { continueWatching: 'देखना जारी रखें', newMovies: 'नई फ़िल्में', popularSeries: 'लोकप्रिय सीरीज़', mostWatched: 'सबसे अधिक देखी गई', topOfWeek: 'सप्ताह के शीर्ष', liveChannels: 'लाइव टीवी चैनल', browseByCountry: 'देश के अनुसार देखें', seeAll: 'सभी देखें' },
    saved: { title: 'मेरा खाता', myListTab: 'मेरी सूची', historyTab: 'इतिहास', downloadsTab: 'डाउनलोड', settingsTab: 'सेटिंग्स', languageLabel: 'प्रदर्शन भाषा', signOut: 'साइन आउट' },
    details: { watchNow: 'अभी देखें', back: 'वापस', synopsis: 'सारांश', cast: 'कलाकार', episodes: 'एपिसोड', similar: 'मिलती-जुलती फ़िल्में', share: 'शेयर करें', embed: 'एम्बेड' },
    player: { chooseAudioTitle: 'ऑडियो भाषा चुनें', playMainLanguage: 'मुख्य भाषा में चलाएं', playSwahiliLanguage: 'स्वाहिली डब में चलाएं' },
  }),
  ko: createIntlCopy({
    nav: { home: '홈', movies: '영화', series: '시리즈', cast: '출연진', live: '라이브 TV', saved: '계정', search: '검색', signIn: '로그인', languageButton: '언어' },
    hero: { watchNow: '지금 시청', addToList: '내 목록', inMyList: '목록에 추가됨', details: '상세 정보', movie: '영화', series: '시리즈' },
    sections: { continueWatching: '이어서 시청하기', newMovies: '최신 영화', popularSeries: '인기 시리즈', mostWatched: '가장 많이 본 콘텐츠', topOfWeek: '금주의 베스트', liveChannels: '라이브 채널', browseByCountry: '국가별 탐색', seeAll: '전체 보기' },
    saved: { title: '내 계정', myListTab: '내 목록', historyTab: '시청 기록', downloadsTab: '저장된 콘텐츠', settingsTab: '설정', languageLabel: '표시 언어', signOut: '로그아웃' },
    details: { watchNow: '지금 시청', back: '뒤로', synopsis: '줄거리', cast: '출연진', episodes: '에피소드', similar: '비슷한 콘텐츠', share: '공유', embed: '임베드' },
    player: { chooseAudioTitle: '오디오 언어 선택', playMainLanguage: '원본/기본 언어로 재생', playSwahiliLanguage: '스와힐리어 더빙으로 재생' },
  }),
  de: createIntlCopy({
    nav: { home: 'Start', movies: 'Filme', series: 'Serien', cast: 'Besetzung', live: 'Live-TV', saved: 'Konto', search: 'Suche', signIn: 'Anmelden', languageButton: 'Sprache' },
    hero: { watchNow: 'Jetzt ansehen', addToList: 'Meine Liste', inMyList: 'Auf meiner Liste', details: 'Details', movie: 'Film', series: 'Serie' },
    sections: { continueWatching: 'Weiterschauen', newMovies: 'Neue Filme', popularSeries: 'Beliebte Serien', mostWatched: 'Meistgesehen', topOfWeek: 'Top der Woche', liveChannels: 'Live-TV-Sender', browseByCountry: 'Nach Land', seeAll: 'Alle ansehen' },
    saved: { title: 'Mein Konto', myListTab: 'Meine Liste', historyTab: 'Verlauf', downloadsTab: 'Downloads', settingsTab: 'Einstellungen', languageLabel: 'Anzeigesprache', signOut: 'Abmelden' },
    details: { watchNow: 'Jetzt ansehen', back: 'Zurück', synopsis: 'Handlung', cast: 'Besetzung', episodes: 'Episoden', similar: 'Ähnliche Titel', share: 'Teilen', embed: 'Einbetten' },
    player: { chooseAudioTitle: 'Audiosprache wählen', playMainLanguage: 'In Hauptsprache abspielen', playSwahiliLanguage: 'Auf Swahili abspielen' },
  }),
};
