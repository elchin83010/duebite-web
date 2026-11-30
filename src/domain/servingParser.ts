import { MAX_PORTION_GRAMS } from './nutritionCalculator';

export interface ParsedServing {
  portionGrams: number | null;
  portionName: string;
}

const GRAM_UNITS = new Set(['g', 'gr', 'grm', 'gram', 'grams', 'г', 'гр']);

// Matches explicit gram values such as "30 g", "6g", "1 bar (45 g)", "25 гр",
// without matching mg, mcg, kg, ml, or l.
const OFF_GRAM_REGEX =
  /(?:^|[\s(/])(\d+(?:[.,]\d+)?)\s*(?:grams?|grm|gr|g|гр|г)(?=$|[\s)/.,;])/gi;

const NON_GRAM_UNIT_REGEX =
  /(?:^|[\s\d(/])(?:ml|мл|cl|dl|l|л|fl\.?\s*oz|oz|lb|kg|кг|mg|мг|mcg|мкг)(?=$|[\s)/.,;])/i;

function cleanHouseholdServingName(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned.length <= 24 ? cleaned : cleaned.slice(0, 24).trim();
}

function extractOffPortionLabel(rawText: string, matchStart: number): string {
  const prefix = rawText
    .slice(0, matchStart)
    .replace(/\(/g, '')
    .trim()
    .replace(/[-:]+$/, '')
    .trim();
  if (!prefix || /^[\d.,]+$/.test(prefix)) return '';
  return prefix.length <= 24 ? prefix : prefix.slice(0, 24).trim();
}

export function parseUsdaServing(
  servingSize: number | null | undefined,
  servingSizeUnit: string | null | undefined,
  householdServingText?: string | null,
): ParsedServing {
  const unit = (servingSizeUnit ?? '').trim().toLowerCase();
  if (!GRAM_UNITS.has(unit)) {
    return { portionGrams: null, portionName: '' };
  }
  if (
    servingSize === null ||
    servingSize === undefined ||
    !Number.isFinite(servingSize) ||
    servingSize < 0.1 ||
    servingSize > MAX_PORTION_GRAMS
  ) {
    return { portionGrams: null, portionName: '' };
  }
  return {
    portionGrams: servingSize,
    portionName: cleanHouseholdServingName(householdServingText),
  };
}

export function parseOpenFoodFactsServing(
  _servingQuantity: number | null | undefined,
  servingSizeText: string | null | undefined,
): ParsedServing {
  const rawText = (servingSizeText ?? '').trim();
  if (!rawText) {
    // Never assume serving_quantity is grams when serving_size unit is absent.
    return { portionGrams: null, portionName: '' };
  }

  let lastMatch: RegExpExecArray | null = null;
  OFF_GRAM_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = OFF_GRAM_REGEX.exec(rawText)) !== null) {
    lastMatch = m;
  }

  if (lastMatch) {
    const parsed = Number(lastMatch[1].replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= MAX_PORTION_GRAMS) {
      const label = extractOffPortionLabel(rawText, lastMatch.index);
      return { portionGrams: parsed, portionName: label };
    }
  }

  if (NON_GRAM_UNIT_REGEX.test(rawText)) {
    return { portionGrams: null, portionName: '' };
  }

  return { portionGrams: null, portionName: '' };
}
