import { CatalogFilterState, LiveChannel, MediaItem, PageView } from '../types/media';
import { NELIPLAY_LOGO_BANNER } from '../components/BrandMark';
import { countryToDemonym } from '../data/catalog';

function setMetaTag(selector: string, attrName: string, attrValue: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(url: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

function setJsonLd(payload: Record<string, unknown>) {
  let script = document.getElementById('neliplay-jsonld') as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'neliplay-jsonld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(payload);
}

export function slugifyCategory(val: string): string {
  return val.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function updateDocumentSeo(options: {
  activePage: PageView;
  detailsItem: MediaItem | null;
  activeLiveChannel?: LiveChannel | null;
  filters?: CatalogFilterState;
}) {
  const origin = window.location.origin;
  const { activePage, detailsItem, activeLiveChannel, filters } = options;

  // 1. Individual Movie / Series Watch Page
  if (detailsItem) {
    const demonym = countryToDemonym(detailsItem.country);
    const pageTitle = `${detailsItem.title} | Watch it on NeliPlay — Stream It Now`;
    const description = `Watch ${detailsItem.title} (${detailsItem.year}, ${demonym}) in HD on NeliPlay. Stream ${detailsItem.title} now — ${detailsItem.synopsisEn}`;
    const rawImg = detailsItem.image || detailsItem.backdropImage || NELIPLAY_LOGO_BANNER;
    const imageUrl = rawImg.startsWith('http') ? rawImg : `${origin}${rawImg}`;
    const canonicalUrl = `${origin}/watch/${detailsItem.watchId}`;

    document.title = pageTitle;
    setMetaTag('meta[name="description"]', 'name', 'description', description);
    setMetaTag('meta[property="og:title"]', 'property', 'og:title', pageTitle);
    setMetaTag('meta[property="og:description"]', 'property', 'og:description', description);
    setMetaTag('meta[property="og:image"]', 'property', 'og:image', imageUrl);
    setMetaTag(
      'meta[property="og:type"]',
      'property',
      'og:type',
      detailsItem.kind === 'series' ? 'video.tv_show' : 'video.movie'
    );
    setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', pageTitle);
    setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', description);
    setMetaTag('meta[name="twitter:image"]', 'name', 'twitter:image', imageUrl);
    setCanonical(canonicalUrl);

    setJsonLd({
      '@context': 'https://schema.org',
      '@type': detailsItem.kind === 'series' ? 'TVSeries' : 'Movie',
      identifier: detailsItem.contentId,
      name: detailsItem.title,
      description,
      image: imageUrl,
      datePublished: String(detailsItem.year),
      genre: detailsItem.genres,
      countryOfOrigin: { '@type': 'Country', name: detailsItem.country },
      inLanguage: detailsItem.language,
      url: canonicalUrl,
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: detailsItem.rating,
        bestRating: 10,
        ratingCount: 1200,
      },
      potentialAction: {
        '@type': 'WatchAction',
        target: canonicalUrl,
      },
    });
    return;
  }

  // 2. Live TV Watch Page (/live/:watchId)
  if (activePage === 'live' && activeLiveChannel) {
    const pageTitle = `Watch ${activeLiveChannel.name} Live | NeliPlay Live TV`;
    const description = `Stream ${activeLiveChannel.name} (${activeLiveChannel.categoryEn}) live on NeliPlay. ${activeLiveChannel.descriptionEn}`;
    const imageUrl = activeLiveChannel.previewImage.startsWith('http')
      ? activeLiveChannel.previewImage
      : `${origin}${NELIPLAY_LOGO_BANNER}`;
    const canonicalUrl = `${origin}/live/${activeLiveChannel.watchId}`;

    document.title = pageTitle;
    setMetaTag('meta[name="description"]', 'name', 'description', description);
    setMetaTag('meta[property="og:title"]', 'property', 'og:title', pageTitle);
    setMetaTag('meta[property="og:description"]', 'property', 'og:description', description);
    setMetaTag('meta[property="og:image"]', 'property', 'og:image', imageUrl);
    setMetaTag('meta[property="og:type"]', 'property', 'og:type', 'video.other');
    setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', pageTitle);
    setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', description);
    setMetaTag('meta[name="twitter:image"]', 'name', 'twitter:image', imageUrl);
    setCanonical(canonicalUrl);

    setJsonLd({
      '@context': 'https://schema.org',
      '@type': 'BroadcastService',
      identifier: activeLiveChannel.contentId,
      name: activeLiveChannel.name,
      description,
      url: canonicalUrl,
    });
    return;
  }

  // 3. Country / Genre / Year / Swahili Narrated Filtered SEO
  if ((activePage === 'movies' || activePage === 'series' || activePage === 'anime' || activePage === 'short_drama') && filters) {
    if (filters.country && filters.country !== 'All') {
      const demonym = countryToDemonym(filters.country);
      const kindWord = activePage === 'series' ? 'Series' : activePage === 'anime' ? 'Anime' : activePage === 'short_drama' ? 'Short Dramas' : 'Movies';
      const title = `Watch All ${demonym} ${kindWord} on NeliPlay`;
      const desc = `Watch all ${demonym} ${kindWord.toLowerCase()} in HD and Swahili narrated on NeliPlay. Stream ${filters.country} cinema online now.`;
      const canonicalUrl = `${origin}/country/${slugifyCategory(filters.country)}`;
      const bannerUrl = `${origin}${NELIPLAY_LOGO_BANNER}`;
      document.title = title;
      setMetaTag('meta[name="description"]', 'name', 'description', desc);
      setMetaTag('meta[property="og:title"]', 'property', 'og:title', title);
      setMetaTag('meta[property="og:description"]', 'property', 'og:description', desc);
      setMetaTag('meta[property="og:image"]', 'property', 'og:image', bannerUrl);
      setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
      setCanonical(canonicalUrl);
      setJsonLd({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description: desc, url: canonicalUrl });
      return;
    }

    if (filters.genre && filters.genre !== 'All') {
      const kindWord = activePage === 'series' ? 'Series' : activePage === 'anime' ? 'Anime' : activePage === 'short_drama' ? 'Short Dramas' : 'Movies';
      const title = `Watch All ${filters.genre} ${kindWord} on NeliPlay`;
      const desc = `Stream top ${filters.genre} ${kindWord.toLowerCase()} in HD and Swahili narrated on NeliPlay.`;
      const canonicalUrl = `${origin}/genre/${slugifyCategory(filters.genre)}`;
      document.title = title;
      setMetaTag('meta[name="description"]', 'name', 'description', desc);
      setMetaTag('meta[property="og:title"]', 'property', 'og:title', title);
      setMetaTag('meta[property="og:description"]', 'property', 'og:description', desc);
      setCanonical(canonicalUrl);
      return;
    }

    if (filters.year && filters.year !== 'All') {
      const title = `Watch ${filters.year} Movies & Series on NeliPlay`;
      const desc = `Stream top ${filters.year} movies and series in HD on NeliPlay.`;
      const canonicalUrl = `${origin}/year/${filters.year}`;
      document.title = title;
      setMetaTag('meta[name="description"]', 'name', 'description', desc);
      setMetaTag('meta[property="og:title"]', 'property', 'og:title', title);
      setCanonical(canonicalUrl);
      return;
    }

    if (filters.audio === 'swahili') {
      const title = 'Watch All Swahili Narrated Movies on NeliPlay';
      const desc = 'Stream international movies translated and narrated in Swahili in HD on NeliPlay.';
      document.title = title;
      setMetaTag('meta[name="description"]', 'name', 'description', desc);
      setCanonical(`${origin}/swahili-narrated`);
      return;
    }
  }

  const pageLabels: Record<PageView, { title: string; desc: string; path: string }> = {
    home: {
      title: 'NeliPlay — Watch Movies, Series, Short Dramas, Anime & Live TV',
      desc: 'Stream international movies, Chinese & Korean dramas, vertical Short Dramas, Anime, Swahili narrated films, and Live TV channels in HD on NeliPlay.',
      path: '/',
    },
    movies: {
      title: 'Watch Movies by Country, Genre & Year | NeliPlay',
      desc: 'Browse and stream HD movies from China, South Korea, USA, India, Tanzania, and Nigeria on NeliPlay.',
      path: '/movies',
    },
    series: {
      title: 'Watch TV Series & Episodes Online | NeliPlay',
      desc: 'Stream top international and Swahili TV series with full seasons and subtitles on NeliPlay.',
      path: '/series',
    },
    anime: {
      title: 'Watch Anime & Donghua Series Online | NeliPlay',
      desc: 'Stream Chinese donghua, Japanese anime series, and animated films in HD on NeliPlay.',
      path: '/anime',
    },
    short_drama: {
      title: 'Watch Short Dramas Online | NeliPlay',
      desc: 'Watch vertical 9:16 short dramas, serialized mini-episodes, and trending reels on NeliPlay.',
      path: '/short-dramas',
    },
    cast: {
      title: 'Cast, Actors & Directors Directory | NeliPlay',
      desc: 'Explore movie stars, K-drama and C-drama actors, anime voice cast, Swahili stars, and directors on NeliPlay.',
      path: '/cast',
    },
    live: {
      title: 'Live TV Channels — News, Movies & Kids | NeliPlay',
      desc: 'Watch live news, kids, lifestyle, and movie TV channels online in HD on NeliPlay.',
      path: '/live',
    },
    search: {
      title: 'Search Movies, Short Dramas, Anime & Content IDs | NeliPlay',
      desc: 'Search movies, short dramas, anime, countries, genres, Content ID, Watch ID, or Live TV channels on NeliPlay.',
      path: '/search',
    },
    saved: {
      title: 'My List, Watchlist & Downloads | NeliPlay',
      desc: 'Manage your NeliPlay watchlist, history, offline downloads, and 10 international language settings.',
      path: '/my-list',
    },
    embed: {
      title: 'NeliPlay Embedded Video Player',
      desc: 'Stream HD movies, series, and live TV via the official NeliPlay embeddable video player.',
      path: '/embed',
    },
    admin: {
      title: 'NeliPlay',
      desc: 'NeliPlay streaming service.',
      path: '/123/admin',
    },
  };

  const info = pageLabels[activePage];
  const bannerUrl = `${origin}${NELIPLAY_LOGO_BANNER}`;
  const canonicalUrl = `${origin}${info.path}`;

  document.title = info.title;
  setMetaTag('meta[name="robots"]', 'name', 'robots', activePage === 'admin' ? 'noindex, nofollow' : 'index, follow');
  setMetaTag('meta[name="description"]', 'name', 'description', info.desc);
  setMetaTag('meta[property="og:title"]', 'property', 'og:title', info.title);
  setMetaTag('meta[property="og:description"]', 'property', 'og:description', info.desc);
  setMetaTag('meta[property="og:image"]', 'property', 'og:image', bannerUrl);
  setMetaTag('meta[property="og:type"]', 'property', 'og:type', 'website');
  setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
  setMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', info.title);
  setMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', info.desc);
  setMetaTag('meta[name="twitter:image"]', 'name', 'twitter:image', bannerUrl);
  setCanonical(canonicalUrl);

  setJsonLd({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'NeliPlay',
    url: origin,
    description: info.desc,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${origin}/search?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  });
}
