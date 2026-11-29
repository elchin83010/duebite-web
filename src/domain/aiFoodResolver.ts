import type { FoodRepository } from '../data/foodRepository';
import { formatNumber } from './nutritionCalculator';
import { FoodSource, type FoodCandidate } from './types';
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
}

const MAX_SUGGESTIONS = 5;

const STOP_WORDS = new Set([
  'with', 'and', 'or', 'the', 'in', 'on', 'of', 'for', 'style', 'made',
  'без', 'или', 'для', 'под', 'из', 'на', 'по',
]);

const WHOLE_DISH_MARKERS = new Set([
  'burger', 'hamburger', 'cheeseburger', 'sandwich', 'sub', 'hotdog', 'shawarma',
  'kebab', 'burrito', 'taco', 'pizza', 'pie', 'wrap', 'panini', 'toast', 'bun', 'roll',
  'бургер', 'гамбургер', 'чизбургер', 'сэндвич', 'бутерброд', 'шаурма', 'пицца', 'ролл',
]);

const ISOLATED_FILLING_MARKERS = new Set([
  'patty', 'patties', 'cutlet', 'cutlets', 'meatball', 'meatballs', 'filling',
  'seasoning', 'mix', 'sauce', 'dressing', 'ketchup', 'mayo', 'mayonnaise',
  'bouillon', 'powder', 'котлета', 'котлеты', 'фарш', 'соус', 'приправа', 'бульон',
]);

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

interface ScoredCandidate {
  candidate: FoodCandidate;
  score: number;
  isStrong: boolean;
}

function scoreCandidate(query: string, candidate: FoodCandidate): ScoredCandidate {
  const queryTokens = tokenize(query);
  const candTokens = tokenize(candidate.name);
  if (queryTokens.length === 0 || candTokens.length === 0) {
    return { candidate, score: 0, isStrong: false };
  }

  const querySet = Array.from(new Set(queryTokens));
  const candSet = Array.from(new Set(candTokens));
  const matchedQuery = querySet.filter((qt) => candSet.some((ct) => tokensMatch(qt, ct))).length;
  const matchedCand = candSet.filter((ct) => querySet.some((qt) => tokensMatch(qt, ct))).length;

  const recall = matchedQuery / querySet.length;
  const precision = matchedCand / candSet.length;

  const wholeDishList = Array.from(WHOLE_DISH_MARKERS);
  const isolatedList = Array.from(ISOLATED_FILLING_MARKERS);

  const queryNeedsWholeDish = querySet.some((qt) => wholeDishList.some((m) => tokensMatch(qt, m)));
  const candHasWholeDish = candSet.some((ct) => wholeDishList.some((m) => tokensMatch(ct, m)));
  const candIsIsolatedFilling =
    candSet.some((ct) => isolatedList.some((m) => tokensMatch(ct, m))) &&
    !querySet.some((qt) => isolatedList.some((m) => tokensMatch(qt, m)));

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
  const penalty = wholeDishMismatch ? -50 : 0;

  const score = recall * 60 + precision * 25 + exactBonus + sourceBonus + penalty;
  const strongThreshold = querySet.length <= 2 ? 0.99 : 0.65;
  const isStrong =
    !wholeDishMismatch &&
    matchedQuery > 0 &&
    recall >= strongThreshold &&
    precision >= 0.34;

  return { candidate, score, isStrong };
}

export function evaluateCandidates(
  query: string,
  candidates: readonly FoodCandidate[],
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
    .map((c) => scoreCandidate(query, c))
    .sort((a, b) => b.score - a.score);

  const suggestions = scored.slice(0, MAX_SUGGESTIONS).map((s) => s.candidate);
  const bestStrong = scored.find((s) => s.isStrong)?.candidate ?? null;
  return {
    bestStrong,
    suggestions,
    confidence: bestStrong ? 'STRONG' : 'WEAK',
  };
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
  return {
    localId: index,
    foodName: item.name,
    searchQuery: item.searchQuery,
    gramsText: formatNumber(item.approxGrams),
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
      const localEvaluated = evaluateCandidates(item.searchQuery, localSearch.items);
      if (localEvaluated.confidence === 'STRONG' && localEvaluated.bestStrong) {
        matchResult = localEvaluated;
      } else {
        const remoteSearch = await this.foodRepository.searchFoods(item.searchQuery, usdaApiKey, {
          includeRemote: true,
          remoteTimeoutMs: SEARCH_TIMEOUT_MS,
          signal,
        });
        matchResult = evaluateCandidates(item.searchQuery, remoteSearch.items);
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      matchResult = { bestStrong: null, suggestions: [], confidence: 'NONE' };
    }

    const bestMatch = matchResult.bestStrong;
    if (matchResult.confidence === 'STRONG' && bestMatch) {
      return {
        localId: index,
        foodName: item.name,
        searchQuery: item.searchQuery,
        gramsText: formatNumber(item.approxGrams),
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
