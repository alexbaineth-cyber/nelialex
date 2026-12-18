export interface SearchableMediaLike {
  id: string;
  contentId?: string;
  watchId?: string;
  shareId?: string;
  sourceId?: string;
  tmdbId?: number;
  imdbId?: string;
  kind?: string;
  contentType?: string;
  categoryLabel?: string;
  providerOriginalCategory?: string;
  title: string;
  originalTitle?: string;
  alternativeTitles?: string[];
  year?: number;
  country?: string;
  genres?: string[];
  language?: string;
  swahiliNarrated?: boolean;
  synopsisEn?: string;
  synopsisSw?: string;
  originalSynopsis?: string;
  remarks?: string;
  cast?: { name: string }[];
  ageRating?: string;
  featured?: boolean;
  popular?: boolean;
  rating?: number;
  updatedAt?: number;
}

const GENRE_SYNONYM_GROUPS: string[][] = [
  ['action', 'martial', 'kungfu', 'wuxia', 'fight', 'combat', 'hero', 'superhero', '动作'],
  ['adventure', 'quest', 'expedition', 'journey', '冒险'],
  ['animation', 'anime', 'cartoon', 'donghua', 'animated', 'ova', '动漫', '动画'],
  ['comedy', 'funny', 'humor', 'sitcom', 'parody', '喜剧'],
  ['crime', 'mafia', 'gangster', 'detective', 'police', 'heist', 'murder', '犯罪'],
  ['documentary', 'doc', 'docu', 'biography', 'history', '纪录片'],
  ['drama', 'melodrama', 'family', 'urban', 'period', '剧情'],
  ['fantasy', 'magic', 'xianxia', 'mythology', 'immortal', 'supernatural', '奇幻', '古装仙侠'],
  ['horror', 'scary', 'ghost', 'zombie', 'haunted', 'slasher', 'demon', '恐怖'],
  ['romance', 'romantic', 'love', 'ceo', 'marriage', 'wedding', 'couple', 'sweet', 'crush', 'husband', 'wife', '爱情', '言情总裁', '言情', '甜宠'],
  ['revenge', 'betray', 'betrayal', 'payback', 'counterattack', 'karma', '复仇', '逆袭', '反转爽剧'],
  ['rebirth', 'reincarnation', 'transmigrate', 'time travel', 'past life', '重生', '穿越', '穿越年代', '重生民国'],
  ['billionaire', 'rich', 'wealthy', 'tycoon', 'heir', 'heiress', '豪门', '首富', '总裁', '千金'],
  ['sci-fi', 'scifi', 'sci', 'science fiction', 'cyberpunk', 'space', 'alien', 'future', 'robot', '科幻'],
  ['thriller', 'suspense', 'mystery', 'psychological', 'spy', 'noir', '惊悚', '悬疑', '脑洞悬疑'],
  ['war', 'military', 'army', 'soldier', 'battle', '战争'],
  ['adult theme', 'adult theme 18', 'adult', '18+', '18', 'tv ma', 'nc 17', 'mature cinema', 'mature drama', 'mature', '0ccccs', 'relationship drama', '伦理片', '伦理'],
  ['short drama', 'short_drama', 'short', 'vertical', 'reel', 'mini', 'micro drama', '短剧', '漫剧'],
  ['swahili', 'kiswahili', 'swahili narrated', 'tafsiri', 'dj'],
];

// Cross-lingual keyword bridges so partial or full English queries also match Chinese/provider titles (especially Short Dramas)
const CROSS_LINGUAL_HINTS: { prefixes: string[]; chineseTerms: string[]; aliases: string[] }[] = [
  { prefixes: ['spi', 'spid', 'spide', 'spider'], chineseTerms: ['蜘蛛侠', '蜘蛛'], aliases: ['spider-man', 'spiderman', 'spider'] },
  { prefixes: ['ava', 'avat', 'avata', 'avatar'], chineseTerms: ['阿凡达'], aliases: ['avatar'] },
  { prefixes: ['bat', 'batm', 'batma', 'batman'], chineseTerms: ['蝙蝠侠'], aliases: ['batman', 'dark knight'] },
  { prefixes: ['iro', 'iron'], chineseTerms: ['钢铁侠'], aliases: ['iron man'] },
  { prefixes: ['sup', 'supe', 'super'], chineseTerms: ['超人'], aliases: ['superman', 'superhero'] },
  { prefixes: ['ave', 'aven', 'aveng', 'avenger'], chineseTerms: ['复仇者'], aliases: ['avengers'] },
  { prefixes: ['dea', 'dead', 'deadp'], chineseTerms: ['死侍'], aliases: ['deadpool'] },
  { prefixes: ['ven', 'veno', 'venom'], chineseTerms: ['毒液'], aliases: ['venom'] },
  { prefixes: ['jok', 'joke', 'joker'], chineseTerms: ['小丑'], aliases: ['joker'] },
  { prefixes: ['dun', 'dune'], chineseTerms: ['沙丘'], aliases: ['dune'] },
  { prefixes: ['mat', 'matr', 'matri', 'matrix'], chineseTerms: ['黑客帝国'], aliases: ['matrix'] },
  { prefixes: ['joh', 'john', 'wic', 'wick'], chineseTerms: ['疾速追杀'], aliases: ['john wick'] },
  { prefixes: ['fas', 'fast', 'fur', 'furi'], chineseTerms: ['速度与激情'], aliases: ['fast furious'] },
  { prefixes: ['zom', 'zomb', 'zombie'], chineseTerms: ['僵尸', '丧尸', '釜山行'], aliases: ['zombie'] },
  { prefixes: ['nar', 'naru', 'narut'], chineseTerms: ['火影忍者'], aliases: ['naruto'] },
  { prefixes: ['one', 'pie', 'piec', 'piece'], chineseTerms: ['海贼王'], aliases: ['one piece'] },
  { prefixes: ['dra', 'drag', 'drago', 'dragon'], chineseTerms: ['龙珠', '龙'], aliases: ['dragon'] },
  { prefixes: ['pan', 'pand', 'panda'], chineseTerms: ['功夫熊猫', '熊猫'], aliases: ['panda'] },
  { prefixes: ['sha', 'shar', 'shark'], chineseTerms: ['巨齿鲨', '鲨'], aliases: ['shark', 'meg'] },
  { prefixes: ['ali', 'alie', 'alien'], chineseTerms: ['异形', '外星'], aliases: ['alien'] },
  { prefixes: ['gho', 'ghos', 'ghost'], chineseTerms: ['鬼', '幽灵'], aliases: ['ghost'] },
  { prefixes: ['nin', 'ninj', 'ninja'], chineseTerms: ['忍者'], aliases: ['ninja'] },
  { prefixes: ['kin', 'king'], chineseTerms: ['国王', '王者', '王'], aliases: ['king'] },
  { prefixes: ['lov', 'love'], chineseTerms: ['爱', '恋', '偏爱', '宠'], aliases: ['love', 'romance', 'sweet love'] },
  // Short Drama & Asian Drama English -> Chinese Tropes
  { prefixes: ['ceo', 'bos', 'boss'], chineseTerms: ['总裁', '霸总', 'boss'], aliases: ['ceo', 'boss', 'president'] },
  { prefixes: ['bil', 'bill', 'rich', 'weal', 'tyco'], chineseTerms: ['首富', '豪门', '亿万', '富豪'], aliases: ['billionaire', 'rich', 'wealthy', 'tycoon'] },
  { prefixes: ['mar', 'marr', 'wed', 'flas'], chineseTerms: ['闪婚', '婚', '嫁', '婚礼', '新娘'], aliases: ['marriage', 'married', 'wedding', 'flash marriage', 'bride'] },
  { prefixes: ['hus', 'husb'], chineseTerms: ['老公', '夫', '丈夫', '前夫'], aliases: ['husband', 'ex-husband'] },
  { prefixes: ['wif', 'wife'], chineseTerms: ['老婆', '妻', '妻子', '前妻'], aliases: ['wife', 'ex-wife'] },
  { prefixes: ['div', 'divo', 'divor'], chineseTerms: ['离婚', '离异', '弃'], aliases: ['divorce'] },
  { prefixes: ['rev', 'reve', 'reven', 'betr'], chineseTerms: ['复仇', '逆袭', '打脸', '虐渣', '报复'], aliases: ['revenge', 'betrayal', 'payback', 'counterattack'] },
  { prefixes: ['reb', 'rebi', 'rein', 'tran'], chineseTerms: ['重生', '穿越', '回到', '重来'], aliases: ['rebirth', 'reborn', 'reincarnation', 'transmigrate', 'time travel'] },
  { prefixes: ['sec', 'secr', 'hidd'], chineseTerms: ['隐瞒', '秘密', '隐藏', '马甲', '真身', '身份'], aliases: ['secret', 'hidden', 'disguise', 'undercover'] },
  { prefixes: ['hei', 'heir', 'prin', 'quee', 'empr'], chineseTerms: ['千金', '公主', '女王', '皇后', '少爷', '大小姐'], aliases: ['heiress', 'heir', 'princess', 'queen', 'empress'] },
  { prefixes: ['sub', 'subs', 'fake'], chineseTerms: ['替身', '假', '冒牌', '契约'], aliases: ['substitute', 'fake', 'contract'] },
  { prefixes: ['doc', 'doct', 'heal'], chineseTerms: ['神医', '医生', '医仙'], aliases: ['doctor', 'miracle doctor'] },
  { prefixes: ['bab', 'baby', 'kid', 'twin', 'preg'], chineseTerms: ['萌宝', '娃', '孕', '龙凤胎', '孩子'], aliases: ['baby', 'kids', 'twins', 'pregnant'] },
  { prefixes: ['sho', 'shor', 'dram'], chineseTerms: ['短剧', '漫剧'], aliases: ['short drama', 'short dramas', 'drama'] },
  { prefixes: ['aca', 'acad', 'sch'], chineseTerms: ['学院', '校园', '大学'], aliases: ['academy', 'school', 'campus'] },
  { prefixes: ['maf', 'mafi', 'gang'], chineseTerms: ['黑帮', '大佬', '枭雄'], aliases: ['mafia', 'gangster'] },
  { prefixes: ['sys', 'syst'], chineseTerms: ['系统'], aliases: ['system'] },
  { prefixes: ['kun', 'kung', 'mart', 'wuxi'], chineseTerms: ['功夫', '武侠', '战神', '剑'], aliases: ['kung fu', 'martial arts', 'wuxia', 'god of war'] },
];

export function normalizeSearchText(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[-_:.,/\\|()[\]{}!?+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSearchQuery(query: string): string[] {
  const norm = normalizeSearchText(query);
  if (!norm) return [];
  return norm.split(' ').filter((tok) => tok.length >= 1);
}

export function expandGenreSynonyms(term: string): string[] {
  const clean = normalizeSearchText(term);
  if (!clean || clean === 'all') return [];
  const results = new Set<string>([clean]);
  for (const group of GENRE_SYNONYM_GROUPS) {
    if (
      group.some(
        (item) =>
          item === clean ||
          (clean.length >= 3 && (item.startsWith(clean) || item.includes(clean)))
      )
    ) {
      for (const item of group) results.add(item);
    }
  }
  return Array.from(results);
}

export function getCrossLingualChineseTerms(query: string): string[] {
  const norm = normalizeSearchText(query);
  if (norm.length < 2) return [];
  const tokens = norm.split(' ').filter((t) => t.length >= 2);
  const candidates = [norm, ...tokens];
  const out: string[] = [];
  for (const hint of CROSS_LINGUAL_HINTS) {
    const hit = candidates.some(
      (cand) =>
        hint.prefixes.some((p) => cand === p || cand.startsWith(p) || p.startsWith(cand)) ||
        hint.aliases.some((a) => a.includes(cand) || cand.includes(a))
    );
    if (hit) {
      out.push(...hint.chineseTerms);
    }
  }
  return Array.from(new Set(out));
}

function boundedLevenshtein(a: string, b: string, maxDist = 1): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const prev = new Array<number>(cols);
  const curr = new Array<number>(cols);
  for (let j = 0; j < cols; j += 1) prev[j] = j;
  for (let i = 1; i < rows; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j < cols; j += 1) prev[j] = curr[j];
  }
  return prev[cols - 1];
}

export function matchesGenreFilter(item: SearchableMediaLike, genreFilter: string): boolean {
  const cleanFilter = normalizeSearchText(genreFilter);
  if (!cleanFilter || cleanFilter === 'all') return true;
  if (
    (cleanFilter.includes('adult') || cleanFilter.includes('18') || cleanFilter === 'mature drama') &&
    (item.ageRating === '18+' || item.ageRating === 'NC-17' || item.providerOriginalCategory === '伦理片')
  ) {
    return true;
  }
  const synonyms = expandGenreSynonyms(cleanFilter);
  const itemText = normalizeSearchText(
    [
      ...(item.genres || []),
      item.categoryLabel || '',
      item.providerOriginalCategory || '',
      item.contentType || '',
      item.ageRating || '',
    ].join(' ')
  );
  if (!itemText) return false;
  return synonyms.some((syn) => itemText.includes(syn));
}

export function scoreMediaSearchMatch(item: SearchableMediaLike, rawQuery: string): number {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) return 1;

  const compactQuery = normQuery.replace(/\s+/g, '');
  const tokens = tokenizeSearchQuery(normQuery);
  if (tokens.length === 0) return 0;

  const titleNorm = normalizeSearchText(item.title);
  const titleCompact = titleNorm.replace(/\s+/g, '');
  const titleWords = titleNorm.split(' ').filter(Boolean);

  const origNorm = normalizeSearchText(item.originalTitle);
  const altNorms = (item.alternativeTitles || []).map((t) => normalizeSearchText(t)).filter(Boolean);
  const genreNorm = normalizeSearchText(
    [
      ...(item.genres || []),
      item.categoryLabel || '',
      item.providerOriginalCategory || '',
      item.contentType === 'short_drama' ? 'short drama' : item.contentType || '',
      item.swahiliNarrated ? 'swahili narrated kiswahili' : '',
    ].join(' ')
  );
  const metaNorm = normalizeSearchText(
    [
      item.country || '',
      item.language || '',
      item.year ? String(item.year) : '',
      item.contentId || '',
      item.watchId || '',
      item.shareId || '',
      item.sourceId || '',
      item.imdbId || '',
      item.tmdbId ? String(item.tmdbId) : '',
      item.remarks || '',
      ...(item.cast || []).map((c) => c.name),
    ].join(' ')
  );
  const synopsisNorm = normalizeSearchText(
    `${item.synopsisEn || ''} ${item.synopsisSw || ''} ${item.originalSynopsis || ''}`
  );

  const combinedTitles = [titleNorm, origNorm, ...altNorms].filter(Boolean);
  const crossChinese = getCrossLingualChineseTerms(normQuery);

  let score = 0;

  // 1. Direct & prefix title matching (fastest & highest confidence)
  if (titleNorm === normQuery || titleCompact === compactQuery) {
    score = Math.max(score, 1200);
  } else if (titleNorm.startsWith(normQuery) || titleCompact.startsWith(compactQuery)) {
    score = Math.max(score, 950);
  } else if (titleWords.some((w) => w.startsWith(normQuery))) {
    score = Math.max(score, 820);
  } else if (titleNorm.includes(normQuery) || titleCompact.includes(compactQuery)) {
    score = Math.max(score, 700);
  }

  // 2. Original / alternative / Chinese title matching
  for (const alt of [origNorm, ...altNorms]) {
    if (!alt) continue;
    const altCompact = alt.replace(/\s+/g, '');
    if (alt === normQuery || altCompact === compactQuery) {
      score = Math.max(score, 1050);
    } else if (alt.startsWith(normQuery) || alt.split(' ').some((w) => w.startsWith(normQuery))) {
      score = Math.max(score, 780);
    } else if (alt.includes(normQuery) || altCompact.includes(compactQuery)) {
      score = Math.max(score, 620);
    }
  }

  // 3. Cross-lingual title hits (e.g., "spi" / "spider" matching "蜘蛛侠")
  if (crossChinese.length > 0) {
    const rawChineseHaystack = `${item.title || ''} ${item.originalTitle || ''} ${(item.alternativeTitles || []).join(' ')}`;
    if (crossChinese.some((term) => rawChineseHaystack.includes(term))) {
      score = Math.max(score, 680);
    }
  }

  // 4. Multi-word token & overlapping genre/metadata matching
  let matchedTokenCount = 0;
  let tokenWeight = 0;
  for (const tok of tokens) {
    const syns = expandGenreSynonyms(tok);
    const matchesTitleWord = combinedTitles.some((t) =>
      t.split(' ').some((w) => w.startsWith(tok) || w.includes(tok))
    );
    const matchesGenre = syns.some((s) => genreNorm.includes(s));
    const matchesMeta = metaNorm.includes(tok);
    const matchesSynopsis = tok.length >= 3 && synopsisNorm.includes(tok);

    if (matchesTitleWord) {
      matchedTokenCount += 1;
      tokenWeight += 190;
    } else if (matchesGenre) {
      matchedTokenCount += 1;
      tokenWeight += 150;
    } else if (matchesMeta) {
      matchedTokenCount += 1;
      tokenWeight += 120;
    } else if (matchesSynopsis) {
      matchedTokenCount += 1;
      tokenWeight += 75;
    } else if (tok.length >= 4) {
      const typoHit = titleWords.some(
        (w) => w.length >= 4 && boundedLevenshtein(tok, w.slice(0, tok.length), 1) <= 1
      );
      if (typoHit) {
        matchedTokenCount += 1;
        tokenWeight += 95;
      }
    }
  }

  if (matchedTokenCount === tokens.length && matchedTokenCount > 0) {
    score = Math.max(score, 320 + tokenWeight);
  } else if (tokens.length > 1 && matchedTokenCount >= Math.ceil(tokens.length * 0.6)) {
    score = Math.max(score, 160 + tokenWeight);
  }

  // Boost clean featured/higher-rated items slightly when tied
  if (score > 0) {
    if (item.featured) score += 12;
    if (item.popular) score += 8;
    if (typeof item.rating === 'number') score += Math.min(10, item.rating);
  }

  return score;
}
