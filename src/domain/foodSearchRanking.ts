import { FoodSource, type FoodCandidate } from './types';

export const INITIAL_VISIBLE_COUNT = 5;
export const PAGE_INCREMENT = 5;

export function normalizeSearchText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(normalized: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of normalized.split(' ')) {
    if (tok.length >= 2 && !seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  }
  return out;
}

function tokensMatch(qt: string, ct: string): boolean {
  if (qt === ct) return true;
  if (qt.length >= 4 && ct.startsWith(qt)) return true;
  if (ct.length >= 4 && qt.startsWith(ct)) return true;
  return false;
}

function priorityRank(candidate: FoodCandidate): number {
  let base: number;
  switch (candidate.sourceType) {
    case FoodSource.CUSTOM:
      base = 0;
      break;
    case FoodSource.USDA:
      base = 2;
      break;
    case FoodSource.OPEN_FOOD_FACTS:
      base = 3;
      break;
    default:
      base = 4;
      break;
  }
  return candidate.fromCache ? base + 10 : base;
}

function macrosApproximatelyEqual(a: FoodCandidate, b: FoodCandidate): boolean {
  return (
    Math.abs(a.kcalPer100g - b.kcalPer100g) <= 3 &&
    Math.abs(a.proteinPer100g - b.proteinPer100g) <= 1 &&
    Math.abs(a.fatPer100g - b.fatPer100g) <= 1 &&
    Math.abs(a.carbsPer100g - b.carbsPer100g) <= 1
  );
}

export function deduplicateCandidates(items: readonly FoodCandidate[]): FoodCandidate[] {
  if (items.length === 0) return [];

  const prioritized = [...items].sort((a, b) => priorityRank(a) - priorityRank(b));
  const seenKeys = new Set<string>();
  const seenBarcodes = new Set<string>();
  const accepted: FoodCandidate[] = [];

  for (const item of prioritized) {
    if (seenKeys.has(item.cacheKey)) continue;
    seenKeys.add(item.cacheKey);

    const cleanBarcode = item.barcode.trim();
    if (cleanBarcode && seenBarcodes.has(cleanBarcode)) continue;
    if (cleanBarcode) seenBarcodes.add(cleanBarcode);

    const normName = normalizeSearchText(item.name);
    const normBrand = normalizeSearchText(item.brand);
    const duplicateByIdentity = accepted.some((existing) => {
      const existingName = normalizeSearchText(existing.name);
      if (!normName || existingName !== normName) return false;
      const existingBrand = normalizeSearchText(existing.brand);
      if (normBrand === existingBrand) return true;
      if (!normBrand || !existingBrand) return macrosApproximatelyEqual(existing, item);
      return false;
    });

    if (!duplicateByIdentity) {
      accepted.push(item);
    }
  }
  return accepted;
}

function scoreCandidate(
  normalizedQuery: string,
  queryTokens: readonly string[],
  candidate: FoodCandidate,
): number {
  const normName = normalizeSearchText(candidate.name);
  const normBrand = normalizeSearchText(candidate.brand);
  const candTokens = tokenize(normName);

  let score = 0;
  if (normName === normalizedQuery) {
    score += 120;
  } else if (normName.startsWith(normalizedQuery)) {
    score += 70;
  } else if (normName.includes(normalizedQuery)) {
    score += 40;
  } else if (normBrand && normBrand.includes(normalizedQuery)) {
    score += 18;
  }

  if (queryTokens.length > 0 && candTokens.length > 0) {
    const matchedQuery = queryTokens.filter((qt) =>
      candTokens.some((ct) => tokensMatch(qt, ct)),
    ).length;
    const matchedCand = candTokens.filter((ct) =>
      queryTokens.some((qt) => tokensMatch(qt, ct)),
    ).length;
    const recall = matchedQuery / queryTokens.length;
    const precision = matchedCand / candTokens.length;
    score += recall * 35 + precision * 15;
  }

  if (candidate.sourceType === FoodSource.CUSTOM) score += 8;
  else if (candidate.sourceType === FoodSource.USDA) score += 4;
  else if (candidate.sourceType === FoodSource.OPEN_FOOD_FACTS) score += 3;

  if (candidate.fromCache) score -= 2;
  return score;
}

export function deduplicateAndRank(
  query: string,
  items: readonly FoodCandidate[],
): FoodCandidate[] {
  if (items.length === 0) return [];
  const deduplicated = deduplicateCandidates(items);
  const trimmedQuery = query.trim();
  if (!trimmedQuery) return deduplicated;

  const normalizedQuery = normalizeSearchText(trimmedQuery);
  const queryTokens = tokenize(normalizedQuery);

  return deduplicated
    .map((candidate, originalIndex) => ({
      candidate,
      score: scoreCandidate(normalizedQuery, queryTokens, candidate),
      originalIndex,
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.candidate.name.length !== b.candidate.name.length) {
        return a.candidate.name.length - b.candidate.name.length;
      }
      return a.originalIndex - b.originalIndex;
    })
    .map((r) => r.candidate);
}
