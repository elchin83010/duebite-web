import type { FoodRepository } from '../data/foodRepository';
import {
  calculateGramsFromPortions,
  calculateMacros,
  formatNumber,
  parseNonNegativeDouble,
  parsePortionCount,
  parsePortionGrams,
  parsePositiveGrams,
} from './nutritionCalculator';
import { FoodSource, type FoodCandidate, type MacroTotals } from './types';
import type { DetectedAiFood } from '../network/geminiFoodClient';
import { SEARCH_TIMEOUT_MS } from '../network/foodSearchService';

export type MatchConfidence = 'STRONG' | 'WEAK' | 'NONE';

export interface CandidateMatchResult {
  bestStrong: FoodCandidate | null;
  suggestions: FoodCandidate[];
  confidence: MatchConfidence;
}

export interface AiResolvedFoodDraft {
  localId: number;
  foodName: string;
  searchQuery: string;
  gramsText: string;
  kcalText: string;
  proteinText: string;
  fatText: string;
  carbsText: string;
  sourceType: string;
  fromCache: boolean;
  matchedDbName: string | null;
  matchedCandidate: FoodCandidate | null;
  isApprox: boolean;
  isWeakMatch: boolean;
  topSuggestions: FoodCandidate[];
  aiFallbackKcal: string;
  aiFallbackProtein: string;
  aiFallbackFat: string;
  aiFallbackCarbs: string;
  portionName: string;
  portionGramsText: string;
  portionCountText: string;
  usePortionMode: boolean;
}

const MAX_SUGGESTIONS = 5;

const STOP_WORDS = new Set([
  'with', 'and', 'or', 'the', 'in', 'on', 'of', 'for', 'style', 'made',
  'без', 'или', 'для', 'под', 'из', 'на', 'по',
]);

const WHOLE_DISH_MARKERS = [
  'burger', 'hamburger', 'cheeseburger', 'sandwich', 'sub', 'hotdog', 'shawarma',
  'kebab', 'burrito', 'taco', 'pizza', 'pie', 'wrap', 'panini', 'toast', 'bun', 'roll',
  'бургер', 'гамбургер', 'чизбургер', 'сэндвич', 'бутерброд', 'шаурма', 'пицца', 'ролл',
];

const ISOLATED_FILLING_MARKERS = [
  'patty', 'patties', 'cutlet', 'cutlets', 'meatball', 'meatballs', 'filling',
  'seasoning', 'mix', 'sauce', 'dressing', 'ketchup', 'mayo', 'mayonnaise',
  'bouillon', 'powder', 'котлета', 'котлеты', 'фарш', 'соус', 'приправа', 'бульон',
];

const SPREAD_PASTE_MARKERS = [
  'spread', 'paste', 'jam', 'marmalade', 'butter', 'cream', 'crema', 'curd',
  'dip', 'syrup', 'topping', 'glaze', 'nutella', 'mousse',
  'паста', 'намазка', 'джем', 'варенье', 'крем', 'сироп',
  'ezme', 'krema', 'recel', 'reçel',
];

const DRINK_MARKERS = [
  'tea', 'coffee', 'espresso', 'latte', 'cappuccino', 'mocha', 'americano',
  'juice', 'smoothie', 'milkshake', 'shake', 'soda', 'cola', 'lemonade',
  'drink', 'beverage', 'infusion', 'broth', 'water', 'beer', 'wine',
  'chai', 'matcha',
  'чай', 'кофе', 'сок', 'напиток', 'смузи', 'коктейль', 'лимонад', 'вода',
  'çay', 'cay', 'kahve', 'içecek', 'icecek',
];

const DRY_SNACK_MARKERS = [
  'chips', 'crisp', 'crisps', 'cracker', 'crackers', 'cookie', 'cookies',
  'biscuit', 'powder', 'flour', 'dried', 'dry', 'cereal', 'flakes',
  'чипсы', 'крекер', 'печенье', 'порошок', 'мука', 'сушеный', 'сухой', 'хлопья',
];

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

function tokensMatch(qt: string, ct: string): boolean {
  if (qt === ct) return true;
  if (qt.length >= 4 && ct.startsWith(qt)) return true;
  if (ct.length >= 4 && qt.startsWith(ct)) return true;
  return false;
}

function hasMarker(tokens: readonly string[], markers: readonly string[]): boolean {
  return tokens.some((t) => markers.some((m) => tokensMatch(t, m)));
}

interface ScoredCandidate {
  candidate: FoodCandidate;
  score: number;
  isStrong: boolean;
  matchedQueryCount: number;
  hasCategoryMismatch: boolean;
}

function scoreCandidate(
  query: string,
  candidate: FoodCandidate,
  itemName = '',
): ScoredCandidate {
  const queryTokens = tokenize(query);
  const itemTokens = tokenize(itemName);
  const candTokens = tokenize(candidate.name);
  if ((queryTokens.length === 0 && itemTokens.length === 0) || candTokens.length === 0) {
    return {
      candidate,
      score: 0,
      isStrong: false,
      matchedQueryCount: 0,
      hasCategoryMismatch: false,
    };
  }

  const querySet = Array.from(new Set(queryTokens.length > 0 ? queryTokens : itemTokens));
  const markerContextSet = Array.from(new Set([...querySet, ...itemTokens]));
  const candSet = Array.from(new Set(candTokens));
  const matchedQuery = querySet.filter((qt) => candSet.some((ct) => tokensMatch(qt, ct))).length;
  const matchedCand = candSet.filter((ct) => querySet.some((qt) => tokensMatch(qt, ct))).length;

  const recall = matchedQuery / querySet.length;
  const precision = matchedCand / candSet.length;

  const queryNeedsWholeDish = hasMarker(markerContextSet, WHOLE_DISH_MARKERS);
  const candHasWholeDish = hasMarker(candSet, WHOLE_DISH_MARKERS);
  const candIsIsolatedFilling =
    hasMarker(candSet, ISOLATED_FILLING_MARKERS) &&
    !hasMarker(markerContextSet, ISOLATED_FILLING_MARKERS);

  const queryIsSpread = hasMarker(markerContextSet, SPREAD_PASTE_MARKERS);
  const candIsSpread = hasMarker(candSet, SPREAD_PASTE_MARKERS);
  const queryIsDrink = hasMarker(markerContextSet, DRINK_MARKERS);
  const candIsDrink = hasMarker(candSet, DRINK_MARKERS);
  const queryIsDrySnack = hasMarker(markerContextSet, DRY_SNACK_MARKERS);
  const candIsDrySnack = hasMarker(candSet, DRY_SNACK_MARKERS);

  const categoryMismatch =
    (queryIsSpread && candIsDrink && !candIsSpread) ||
    (!queryIsSpread && queryIsDrink && candIsSpread && !candIsDrink) ||
    (queryIsSpread && candIsDrySnack && !candIsSpread) ||
    (queryIsDrink && !queryIsSpread && !candIsDrink && candIsDrySnack) ||
    (queryIsDrySnack && !queryIsDrink && candIsDrink && !candIsDrySnack);

  const wholeDishMismatch =
    (queryNeedsWholeDish && !candHasWholeDish) ||
    (!queryNeedsWholeDish && candHasWholeDish && recall < 0.75) ||
    candIsIsolatedFilling;

  const sourceBonus =
    candidate.sourceType === FoodSource.CUSTOM
      ? 3
      : candidate.sourceType === FoodSource.USDA
        ? 2
        : candidate.sourceType === FoodSource.OPEN_FOOD_FACTS
          ? 1
          : 0;
  const exactBonus =
    candidate.name.trim().toLowerCase() === query.trim().toLowerCase() ? 25 : 0;
  const penalty = (wholeDishMismatch ? -50 : 0) + (categoryMismatch ? -80 : 0);

  const score = recall * 60 + precision * 25 + exactBonus + sourceBonus + penalty;
  const strongThreshold = querySet.length <= 3 ? 0.99 : 0.75;
  const isStrong =
    !wholeDishMismatch &&
    !categoryMismatch &&
    matchedQuery > 0 &&
    recall >= strongThreshold &&
    precision >= 0.34;

  return {
    candidate,
    score,
    isStrong,
    matchedQueryCount: matchedQuery,
    hasCategoryMismatch: categoryMismatch,
  };
}

export function evaluateCandidates(
  query: string,
  candidates: readonly FoodCandidate[],
  itemName = '',
): CandidateMatchResult {
  if (candidates.length === 0) {
    return { bestStrong: null, suggestions: [], confidence: 'NONE' };
  }
  const seen = new Set<string>();
  const deduped: FoodCandidate[] = [];
  for (const c of candidates) {
    if (!seen.has(c.cacheKey)) {
      seen.add(c.cacheKey);
      deduped.push(c);
    }
  }
  const scored = deduped
    .map((c) => scoreCandidate(query, c, itemName))
    .sort((a, b) => b.score - a.score);

  const relevantSuggestions = scored
    .filter((s) => s.matchedQueryCount > 0 && !s.hasCategoryMismatch)
    .slice(0, MAX_SUGGESTIONS)
    .map((s) => s.candidate);
  const bestStrong = scored.find((s) => s.isStrong)?.candidate ?? null;
  const confidence: MatchConfidence = bestStrong
    ? 'STRONG'
    : relevantSuggestions.length > 0
      ? 'WEAK'
      : 'NONE';

  return {
    bestStrong,
    suggestions: relevantSuggestions,
    confidence,
  };
}

export function effectiveDraftGrams(draft: AiResolvedFoodDraft): number | null {
  if (draft.usePortionMode) {
    const count = parsePortionCount(draft.portionCountText);
    const pGrams = parsePortionGrams(draft.portionGramsText);
    if (count === null || pGrams === null) return null;
    return calculateGramsFromPortions(count, pGrams);
  }
  return parsePositiveGrams(draft.gramsText);
}

export function calculateDraftsTotal(drafts: readonly AiResolvedFoodDraft[]): MacroTotals {
  let kcal = 0;
  let protein = 0;
  let fat = 0;
  let carbs = 0;
  for (const draft of drafts) {
    const g = effectiveDraftGrams(draft) ?? 0;
    const k = parseNonNegativeDouble(draft.kcalText) ?? 0;
    const p = parseNonNegativeDouble(draft.proteinText) ?? 0;
    const f = parseNonNegativeDouble(draft.fatText) ?? 0;
    const c = parseNonNegativeDouble(draft.carbsText) ?? 0;
    const m = calculateMacros(g, k, p, f, c);
    kcal += m.kcal;
    protein += m.protein;
    fat += m.fat;
    carbs += m.carbs;
  }
  return { kcal, protein, fat, carbs };
}

export function buildFallbackDraft(
  index: number,
  item: DetectedAiFood,
  isWeakMatch = false,
  topSuggestions: FoodCandidate[] = [],
): AiResolvedFoodDraft {
  const fbKcal = formatNumber(item.fallbackKcalPer100g ?? 0);
  const fbProtein = formatNumber(item.fallbackProteinPer100g ?? 0);
  const fbFat = formatNumber(item.fallbackFatPer100g ?? 0);
  const fbCarbs = formatNumber(item.fallbackCarbsPer100g ?? 0);
  const aiHasPortion =
    item.portionCount !== null &&
    item.portionCount !== undefined &&
    item.portionCount > 0 &&
    item.portionGrams !== null &&
    item.portionGrams !== undefined &&
    item.portionGrams > 0;
  const totalGrams = aiHasPortion
    ? item.portionCount! * item.portionGrams!
    : item.approxGrams;
  return {
    localId: index,
    foodName: item.name,
    searchQuery: item.searchQuery,
    gramsText: formatNumber(totalGrams),
    kcalText: fbKcal,
    proteinText: fbProtein,
    fatText: fbFat,
    carbsText: fbCarbs,
    sourceType: FoodSource.AI_ESTIMATE,
    fromCache: false,
    matchedDbName: null,
    matchedCandidate: null,
    isApprox: true,
    isWeakMatch: isWeakMatch && topSuggestions.length > 0,
    topSuggestions,
    aiFallbackKcal: fbKcal,
    aiFallbackProtein: fbProtein,
    aiFallbackFat: fbFat,
    aiFallbackCarbs: fbCarbs,
    portionName: item.portionName ?? '',
    portionGramsText:
      item.portionGrams && item.portionGrams > 0 ? formatNumber(item.portionGrams) : '',
    portionCountText:
      item.portionCount && item.portionCount > 0 ? formatNumber(item.portionCount) : '1',
    usePortionMode: aiHasPortion,
  };
}

export function draftFromCandidate(
  localId: number,
  candidate: FoodCandidate,
  grams: number = candidate.lastGrams > 0 ? candidate.lastGrams : 100,
): AiResolvedFoodDraft {
  const dbName =
    candidate.sourceType === FoodSource.USDA ||
    candidate.sourceType === FoodSource.OPEN_FOOD_FACTS
      ? candidate.name
      : null;
  const pGrams = candidate.portionGrams && candidate.portionGrams > 0 ? candidate.portionGrams : null;
  const pCount = pGrams ? Math.max(0.5, Math.round((grams / pGrams) * 4) / 4) : null;
  return {
    localId,
    foodName: candidate.name,
    searchQuery: candidate.name,
    gramsText: formatNumber(grams),
    kcalText: formatNumber(candidate.kcalPer100g),
    proteinText: formatNumber(candidate.proteinPer100g),
    fatText: formatNumber(candidate.fatPer100g),
    carbsText: formatNumber(candidate.carbsPer100g),
    sourceType: candidate.sourceType,
    fromCache: candidate.fromCache,
    matchedDbName: dbName,
    matchedCandidate: candidate,
    isApprox: false,
    isWeakMatch: false,
    topSuggestions: [],
    aiFallbackKcal: '0',
    aiFallbackProtein: '0',
    aiFallbackFat: '0',
    aiFallbackCarbs: '0',
    portionName: candidate.portionName ?? '',
    portionGramsText: pGrams ? formatNumber(pGrams) : '',
    portionCountText: pCount ? formatNumber(pCount) : '1',
    usePortionMode: false,
  };
}

export function replaceDraftWithCandidate(
  draft: AiResolvedFoodDraft,
  candidate: FoodCandidate,
): AiResolvedFoodDraft {
  const dbName =
    candidate.sourceType === FoodSource.USDA ||
    candidate.sourceType === FoodSource.OPEN_FOOD_FACTS
      ? candidate.name
      : null;
  const adoptPortion =
    (!draft.usePortionMode || !draft.portionGramsText.trim()) &&
    Boolean(candidate.portionGrams && candidate.portionGrams > 0);
  return {
    ...draft,
    kcalText: formatNumber(candidate.kcalPer100g),
    proteinText: formatNumber(candidate.proteinPer100g),
    fatText: formatNumber(candidate.fatPer100g),
    carbsText: formatNumber(candidate.carbsPer100g),
    sourceType: candidate.sourceType,
    fromCache: candidate.fromCache,
    matchedDbName: dbName,
    matchedCandidate: candidate,
    isWeakMatch: false,
    portionGramsText:
      adoptPortion && candidate.portionGrams
        ? formatNumber(candidate.portionGrams)
        : draft.portionGramsText,
    portionName: adoptPortion ? (candidate.portionName ?? '') : draft.portionName,
  };
}

export class AiFoodResolver {
  private readonly foodRepository: FoodRepository;

  constructor(foodRepository: FoodRepository) {
    this.foodRepository = foodRepository;
  }

  async resolveAll(
    detected: readonly DetectedAiFood[],
    usdaApiKey: string,
    signal?: AbortSignal,
  ): Promise<AiResolvedFoodDraft[]> {
    return Promise.all(
      detected.map((item, index) => this.resolveSingle(index, item, usdaApiKey, signal)),
    );
  }

  async resolveSingle(
    index: number,
    item: DetectedAiFood,
    usdaApiKey: string,
    signal?: AbortSignal,
  ): Promise<AiResolvedFoodDraft> {
    let matchResult: CandidateMatchResult;
    try {
      const localSearch = await this.foodRepository.searchFoods(item.searchQuery, usdaApiKey, {
        includeRemote: false,
        signal,
      });
      const localEvaluated = evaluateCandidates(
        item.searchQuery,
        localSearch.items,
        item.name,
      );
      if (localEvaluated.confidence === 'STRONG' && localEvaluated.bestStrong) {
        matchResult = localEvaluated;
      } else {
        const remoteSearch = await this.foodRepository.searchFoods(item.searchQuery, usdaApiKey, {
          includeRemote: true,
          remoteTimeoutMs: SEARCH_TIMEOUT_MS,
          signal,
        });
        matchResult = evaluateCandidates(item.searchQuery, remoteSearch.items, item.name);
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      matchResult = { bestStrong: null, suggestions: [], confidence: 'NONE' };
    }

    const bestMatch = matchResult.bestStrong;
    if (matchResult.confidence === 'STRONG' && bestMatch) {
      const aiHasPortion =
        item.portionCount !== null &&
        item.portionCount !== undefined &&
        item.portionCount > 0 &&
        item.portionGrams !== null &&
        item.portionGrams !== undefined &&
        item.portionGrams > 0;
      const resolvedPortionGrams = aiHasPortion
        ? item.portionGrams!
        : bestMatch.portionGrams && bestMatch.portionGrams > 0
          ? bestMatch.portionGrams
          : null;
      const resolvedPortionName = aiHasPortion
        ? (item.portionName ?? '')
        : bestMatch.portionGrams && bestMatch.portionGrams > 0
          ? (bestMatch.portionName ?? '')
          : '';
      const resolvedPortionCount = aiHasPortion
        ? item.portionCount!
        : resolvedPortionGrams && resolvedPortionGrams > 0
          ? Math.max(0.5, Math.round((item.approxGrams / resolvedPortionGrams) * 4) / 4)
          : null;
      const totalGrams = aiHasPortion
        ? item.portionCount! * item.portionGrams!
        : item.approxGrams;

      return {
        localId: index,
        foodName: item.name,
        searchQuery: item.searchQuery,
        gramsText: formatNumber(totalGrams),
        kcalText: formatNumber(bestMatch.kcalPer100g),
        proteinText: formatNumber(bestMatch.proteinPer100g),
        fatText: formatNumber(bestMatch.fatPer100g),
        carbsText: formatNumber(bestMatch.carbsPer100g),
        sourceType: bestMatch.sourceType,
        fromCache: bestMatch.fromCache,
        matchedDbName: bestMatch.name,
        matchedCandidate: bestMatch,
        isApprox: true,
        isWeakMatch: false,
        topSuggestions: matchResult.suggestions,
        aiFallbackKcal: formatNumber(item.fallbackKcalPer100g ?? 0),
        aiFallbackProtein: formatNumber(item.fallbackProteinPer100g ?? 0),
        aiFallbackFat: formatNumber(item.fallbackFatPer100g ?? 0),
        aiFallbackCarbs: formatNumber(item.fallbackCarbsPer100g ?? 0),
        portionName: resolvedPortionName,
        portionGramsText: resolvedPortionGrams ? formatNumber(resolvedPortionGrams) : '',
        portionCountText: resolvedPortionCount ? formatNumber(resolvedPortionCount) : '1',
        usePortionMode: aiHasPortion,
      };
    }

    return buildFallbackDraft(
      index,
      item,
      matchResult.confidence === 'WEAK',
      matchResult.suggestions,
    );
  }
}
