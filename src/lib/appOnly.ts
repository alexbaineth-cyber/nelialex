export function isExcludedFromAppOnly(
  item?: {
    id?: string | null;
    title?: string | null;
    originalTitle?: string | null;
  } | null
): boolean {
  if (!item) return false;
  if (String(item.id || '').toLowerCase() === 'hn-152730') return true;
  const hay = `${item.id || ''} ${item.title || ''} ${item.originalTitle || ''}`.toLowerCase();
  return /spider[\s:._-]*man[\s:._-]*brand[\s:._-]*new[\s:._-]*day/.test(hay);
}

export function isAppOnlyItem(
  item?: {
    id?: string | null;
    title?: string | null;
    originalTitle?: string | null;
    tmdbId?: number | null;
    appOnly?: boolean;
  } | null
): boolean {
  if (!item) return false;
  if (isExcludedFromAppOnly(item)) return false;
  if (item.appOnly) return true;
  if (item.tmdbId === 1003596) return true;
  const hay = `${item.id || ''} ${item.title || ''} ${item.originalTitle || ''}`.toLowerCase();
  return /avengers[\s:._-]*dooms?\s*day/.test(hay);
}
