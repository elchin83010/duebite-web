import React, { useMemo, useState } from 'react';
import {
  IconAdd,
  IconDelete,
  IconEdit,
  IconSearch,
  IconStar,
  IconStarOutline,
} from '../../components/Icons';
import { Modal } from '../../components/Modal';
import type { FoodRepository } from '../../data/foodRepository';
import { calculateDishPer100g, dishToFoodCandidate } from '../../domain/dishCalculator';
import {
  calculateMacros,
  formatNumber,
  parseNonNegativeDouble,
  parsePortionGrams,
} from '../../domain/nutritionCalculator';
import {
  FoodSource,
  cachedFoodToCandidate,
  foodHistoryToCandidate,
  foodSourceLabelKey,
  getUniqueRecentFoods,
  historyKeyFor,
  type CachedFood,
  type CustomDish,
  type CustomFood,
  type FoodCandidate,
  type FoodHistory,
  type FoodSearchResult,
} from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import {
  PortionAmountInput,
  resolvePortionAmount,
  type ResolvedPortionAmount,
} from '../diary/PortionAmountInput';
import { CustomDishDialog } from './CustomDishDialog';

type SourceFilter = 'ALL' | 'CUSTOM' | 'CACHE' | 'USDA' | 'OPEN_FOOD_FACTS';

export interface FoodsScreenProps {
  customFoods: CustomFood[];
  customDishes: CustomDish[];
  cachedFoods: CachedFood[];
  recentFoods: FoodHistory[];
  favoriteFoods: FoodHistory[];
  foodRepository: FoodRepository;
  usdaApiKey: string;
  favoriteKeys: Set<string>;
  t: Translator;
  onToggleFavorite: (candidate: FoodCandidate) => void;
  onToggleHistoryFavorite: (history: FoodHistory) => void;
  onDeleteHistory: (history: FoodHistory) => void;
  onInsertCustomFood: (food: CustomFood) => void;
  onUpdateCustomFood: (food: CustomFood) => void;
  onDeleteCustomFood: (food: CustomFood) => void;
  onInsertCustomDish: (dish: Omit<CustomDish, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateCustomDish: (dish: CustomDish) => void;
  onDeleteCustomDish: (dish: CustomDish) => void;
  onLogCandidateToDiary: (
    candidate: FoodCandidate,
    grams: number,
    portion?: { portionName: string; portionGrams: number | null; portionCount: number | null },
  ) => void;
}

export const FoodsScreen: React.FC<FoodsScreenProps> = ({
  customFoods,
  customDishes,
  cachedFoods,
  recentFoods,
  favoriteFoods,
  foodRepository,
  usdaApiKey,
  favoriteKeys,
  t,
  onToggleFavorite,
  onToggleHistoryFavorite,
  onDeleteHistory,
  onInsertCustomFood,
  onUpdateCustomFood,
  onDeleteCustomFood,
  onInsertCustomDish,
  onUpdateCustomDish,
  onDeleteCustomDish,
  onLogCandidateToDiary,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<SourceFilter>('ALL');
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchResult, setSearchResult] = useState<FoodSearchResult | null>(null);

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingFood, setEditingFood] = useState<CustomFood | null>(null);
  const [showCreateDishDialog, setShowCreateDishDialog] = useState(false);
  const [editingDish, setEditingDish] = useState<CustomDish | null>(null);
  const [loggingCandidate, setLoggingCandidate] = useState<FoodCandidate | null>(null);

  const triggerSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setHasSearched(false);
      setSearchResult(null);
      return;
    }
    setIsSearching(true);
    setHasSearched(true);
    try {
      const res = await foodRepository.searchFoods(q, usdaApiKey, { includeRemote: true });
      setSearchResult(res);
    } finally {
      setIsSearching(false);
    }
  };

  const uniqueRecentFoods = useMemo(() => getUniqueRecentFoods(recentFoods, 20), [recentFoods]);

  const filteredSearchItems = useMemo(() => {
    const list = searchResult?.items ?? [];
    switch (activeFilter) {
      case 'ALL':
        return list;
      case 'CUSTOM':
        return list.filter((i) => i.sourceType === FoodSource.CUSTOM);
      case 'CACHE':
        return list.filter((i) => i.fromCache);
      case 'USDA':
        return list.filter((i) => i.sourceType === FoodSource.USDA);
      case 'OPEN_FOOD_FACTS':
        return list.filter((i) => i.sourceType === FoodSource.OPEN_FOOD_FACTS);
    }
  }, [searchResult, activeFilter]);

  return (
    <div className="stack">
      {/* Search Bar */}
      <form className="row" onSubmit={triggerSearch}>
        <div className="field-input-wrap" style={{ flex: 1 }}>
          <IconSearch size={18} className="muted" />
          <input
            type="search"
            className="field-input"
            value={searchQuery}
            onChange={(e) => {
              const v = e.target.value;
              setSearchQuery(v);
              if (!v.trim()) {
                setHasSearched(false);
                setSearchResult(null);
              }
            }}
            placeholder={t('search_foods_hint')}
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={t('btn_clear')}
              onClick={() => {
                setSearchQuery('');
                setHasSearched(false);
                setSearchResult(null);
              }}
            >
              ✕
            </button>
          )}
        </div>
        <button
          type="submit"
          className="btn btn-tonal"
          disabled={!searchQuery.trim() || isSearching}
        >
          {t('btn_search')}
        </button>
      </form>

      {hasSearched && (
        <div className="chip-row">
          {(
            [
              ['ALL', 'filter_all'],
              ['USDA', 'source_usda'],
              ['OPEN_FOOD_FACTS', 'source_off'],
              ['CACHE', 'source_cache'],
              ['CUSTOM', 'source_custom'],
            ] as const
          ).map(([filter, labelKey]) => (
            <button
              key={filter}
              type="button"
              className={`chip ${activeFilter === filter ? 'selected' : ''}`}
              onClick={() => setActiveFilter(filter)}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
      )}

      {isSearching ? (
        <div className="row" style={{ justifyContent: 'center', padding: '20px 0' }}>
          <span className="spinner" />
          <span className="text-sm">{t('foods_searching')}</span>
        </div>
      ) : hasSearched ? (
        <div className="stack">
          {searchResult?.offlineFallback ? (
            <div className="banner-warning">{t('foods_offline_notice')}</div>
          ) : searchResult?.warningMessage ? (
            <div className="banner-warning">
              {t('foods_partial_error', searchResult.warningMessage)}
            </div>
          ) : null}

          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
            {t('foods_search_results_title', filteredSearchItems.length)}
          </h2>

          {filteredSearchItems.length === 0 ? (
            <div className="card-subtle muted text-sm" style={{ padding: 16 }}>
              {t('foods_search_empty')}
            </div>
          ) : (
            filteredSearchItems.map((candidate) => {
              const favKey = historyKeyFor({
                foodName: candidate.name,
                sourceType: candidate.sourceType,
                cacheKey: candidate.cacheKey,
                barcode: candidate.barcode,
              });
              return (
                <SearchFoodCard
                  key={candidate.cacheKey}
                  candidate={candidate}
                  isFavorite={favoriteKeys.has(favKey)}
                  t={t}
                  onToggleFavorite={() => onToggleFavorite(candidate)}
                  onLog={() => setLoggingCandidate(candidate)}
                />
              );
            })
          )}

          <div className="attribution-footer">{t('foods_attribution_note')}</div>
        </div>
      ) : (
        <div className="stack">
          {/* My Custom Foods */}
          <div className="row-between">
            <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>
              {t('foods_my_title')}
            </h2>
            <button
              type="button"
              className="btn btn-tonal"
              onClick={() => setShowCreateDialog(true)}
            >
              <IconAdd size={18} />
              {t('btn_add')}
            </button>
          </div>

          {customFoods.length === 0 ? (
            <div className="card-subtle muted text-sm" style={{ padding: 16 }}>
              {t('foods_empty')}
            </div>
          ) : (
            customFoods.map((food) => {
              const asCandidate: FoodCandidate = {
                cacheKey: `custom:${food.id}`,
                name: food.name,
                brand: '',
                kcalPer100g: food.kcalPer100g,
                proteinPer100g: food.proteinPer100g,
                fatPer100g: food.fatPer100g,
                carbsPer100g: food.carbsPer100g,
                sourceType: FoodSource.CUSTOM,
                fromCache: false,
                barcode: food.barcode,
                lastGrams: food.lastGrams,
                portionName: food.portionName ?? '',
                portionGrams: food.portionGrams ?? null,
              };
              const favKey = historyKeyFor({
                foodName: asCandidate.name,
                sourceType: asCandidate.sourceType,
                cacheKey: asCandidate.cacheKey,
                barcode: asCandidate.barcode,
              });
              const isFavorite = favoriteKeys.has(favKey);
              return (
                <div key={`custom_${food.id}`} className="card row" style={{ padding: '10px 12px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{food.name}</div>
                    <div className="muted text-xs" style={{ marginTop: 2 }}>
                      {t(
                        'food_per_100g_summary',
                        formatNumber(food.kcalPer100g, 0),
                        formatNumber(food.proteinPer100g),
                        formatNumber(food.fatPer100g),
                        formatNumber(food.carbsPer100g),
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`icon-btn icon-btn-sm ${isFavorite ? 'text-primary' : ''}`}
                    aria-label={t('cd_favorite')}
                    onClick={() => onToggleFavorite(asCandidate)}
                  >
                    {isFavorite ? <IconStar size={18} /> : <IconStarOutline size={18} />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-tonal"
                    style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.82rem' }}
                    onClick={() => setLoggingCandidate(asCandidate)}
                  >
                    {t('btn_add_to_diary')}
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    aria-label={t('cd_edit')}
                    onClick={() => setEditingFood(food)}
                  >
                    <IconEdit size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    aria-label={t('cd_delete')}
                    onClick={() => onDeleteCustomFood(food)}
                  >
                    <IconDelete size={18} />
                  </button>
                </div>
              );
            })
          )}

          {/* My Dishes (Recipes) */}
          <div className="row-between" style={{ marginTop: 8 }}>
            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
              {t('foods_dishes_title')}
            </h2>
            <button
              type="button"
              className="btn btn-tonal"
              data-testid="btn-add-dish"
              onClick={() => setShowCreateDishDialog(true)}
            >
              <IconAdd size={18} />
              {t('btn_add')}
            </button>
          </div>

          {customDishes.length === 0 ? (
            <div className="card-subtle muted text-sm" style={{ padding: 16 }}>
              {t('foods_dishes_empty')}
            </div>
          ) : (
            customDishes.map((dish) => {
              const per100 = calculateDishPer100g(dish.ingredients, dish.cookedWeightGrams);
              const asCandidate = dishToFoodCandidate(dish);
              return (
                <div key={`dish_${dish.id}`} className="card row" style={{ padding: '10px 12px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{dish.name}</div>
                    <div className="muted text-xs" style={{ marginTop: 2 }}>
                      {t(
                        'dish_meta_summary',
                        dish.ingredients.length,
                        formatNumber(dish.cookedWeightGrams),
                      )}
                    </div>
                    <div className="muted text-xs" style={{ marginTop: 2 }}>
                      {t(
                        'food_per_100g_summary',
                        formatNumber(per100.kcal, 0),
                        formatNumber(per100.protein),
                        formatNumber(per100.fat),
                        formatNumber(per100.carbs),
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-tonal"
                    style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.82rem' }}
                    onClick={() => setLoggingCandidate(asCandidate)}
                  >
                    {t('btn_add_to_diary')}
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    aria-label={t('cd_edit')}
                    onClick={() => setEditingDish(dish)}
                  >
                    <IconEdit size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    aria-label={t('cd_delete')}
                    onClick={() => onDeleteCustomDish(dish)}
                  >
                    <IconDelete size={18} />
                  </button>
                </div>
              );
            })
          )}

          {/* Favorites (from shared food_history) */}
          {favoriteFoods.length > 0 && (
            <>
              <h3 style={{ margin: '8px 0 0', fontSize: '1rem', fontWeight: 700 }}>
                {t('section_favorites')}
              </h3>
              {favoriteFoods.map((history) => {
                const candidate = foodHistoryToCandidate(history);
                return (
                  <SearchFoodCard
                    key={`fav_${history.historyKey}`}
                    candidate={candidate}
                    isFavorite
                    t={t}
                    onToggleFavorite={() => onToggleHistoryFavorite(history)}
                    onLog={() => setLoggingCandidate(candidate)}
                  />
                );
              })}
            </>
          )}

          {/* Recent (same shared source and order as Diary "+" menu) */}
          <h3 style={{ margin: '8px 0 0', fontSize: '1rem', fontWeight: 700 }}>
            {t('section_recent')}
          </h3>

          {uniqueRecentFoods.length === 0 ? (
            <div className="card-subtle muted text-sm" style={{ padding: 16 }}>
              {t('foods_recent_empty')}
            </div>
          ) : (
            uniqueRecentFoods.map((history) => {
              const candidate = foodHistoryToCandidate(history);
              const isFavorite = favoriteKeys.has(history.historyKey) || history.isFavorite;
              return (
                <SearchFoodCard
                  key={`recent_${history.historyKey}`}
                  candidate={candidate}
                  isFavorite={isFavorite}
                  t={t}
                  onToggleFavorite={() => onToggleHistoryFavorite(history)}
                  onLog={() => setLoggingCandidate(candidate)}
                  onDelete={() => onDeleteHistory(history)}
                />
              );
            })
          )}

          {/* Offline Cache */}
          <h3 style={{ margin: '8px 0 0', fontSize: '1rem', fontWeight: 700 }}>
            {t('foods_cache_title', cachedFoods.length)}
          </h3>

          {cachedFoods.length === 0 ? (
            <div className="card-subtle muted text-sm" style={{ padding: 16 }}>
              {t('foods_cache_empty')}
            </div>
          ) : (
            cachedFoods.map((cached) => {
              const candidate = cachedFoodToCandidate(cached);
              const favKey = historyKeyFor({
                foodName: candidate.name,
                sourceType: candidate.sourceType,
                cacheKey: candidate.cacheKey,
                barcode: candidate.barcode,
              });
              return (
                <SearchFoodCard
                  key={`cache_${cached.cacheKey}`}
                  candidate={candidate}
                  isFavorite={favoriteKeys.has(favKey)}
                  t={t}
                  onToggleFavorite={() => onToggleFavorite(candidate)}
                  onLog={() => setLoggingCandidate(candidate)}
                />
              );
            })
          )}

          <div className="attribution-footer">{t('foods_attribution_note')}</div>
        </div>
      )}

      {/* Create Custom Food */}
      {showCreateDialog && (
        <CustomFoodDialog
          title={t('dialog_new_food_title')}
          initialFood={null}
          t={t}
          onDismiss={() => setShowCreateDialog(false)}
          onSave={(name, kcal, protein, fat, carbs, portionName, portionGrams) => {
            onInsertCustomFood({
              name,
              kcalPer100g: kcal,
              proteinPer100g: protein,
              fatPer100g: fat,
              carbsPer100g: carbs,
              createdAt: Date.now(),
              isFavorite: false,
              lastGrams: 100,
              lastUsedAt: 0,
              barcode: '',
              portionName,
              portionGrams,
            });
            setShowCreateDialog(false);
          }}
        />
      )}

      {/* Edit Custom Food */}
      {editingFood && (
        <CustomFoodDialog
          title={t('dialog_edit_food_title')}
          initialFood={editingFood}
          t={t}
          onDismiss={() => setEditingFood(null)}
          onSave={(name, kcal, protein, fat, carbs, portionName, portionGrams) => {
            onUpdateCustomFood({
              ...editingFood,
              name,
              kcalPer100g: kcal,
              proteinPer100g: protein,
              fatPer100g: fat,
              carbsPer100g: carbs,
              portionName,
              portionGrams,
            });
            setEditingFood(null);
          }}
        />
      )}

      {/* Create Custom Dish */}
      {showCreateDishDialog && (
        <CustomDishDialog
          title={t('dialog_new_dish_title')}
          initialDish={null}
          foodRepository={foodRepository}
          usdaApiKey={usdaApiKey}
          t={t}
          onDismiss={() => setShowCreateDishDialog(false)}
          onSave={(payload) => {
            onInsertCustomDish(payload);
            setShowCreateDishDialog(false);
          }}
        />
      )}

      {/* Edit Custom Dish */}
      {editingDish && (
        <CustomDishDialog
          title={t('dialog_edit_dish_title')}
          initialDish={editingDish}
          foodRepository={foodRepository}
          usdaApiKey={usdaApiKey}
          t={t}
          onDismiss={() => setEditingDish(null)}
          onSave={(payload) => {
            onUpdateCustomDish({
              ...editingDish,
              name: payload.name,
              ingredients: payload.ingredients,
              cookedWeightGrams: payload.cookedWeightGrams,
              updatedAt: Date.now(),
            });
            setEditingDish(null);
          }}
        />
      )}

      {/* Log Candidate Grams */}
      {loggingCandidate && (
        <LogCandidateGramsDialog
          candidate={loggingCandidate}
          t={t}
          onDismiss={() => setLoggingCandidate(null)}
          onConfirm={(resolved) => {
            onLogCandidateToDiary(loggingCandidate, resolved.grams, {
              portionName: resolved.portionName,
              portionGrams: resolved.portionGrams,
              portionCount: resolved.portionCount,
            });
            setLoggingCandidate(null);
          }}
        />
      )}
    </div>
  );
};

const SearchFoodCard: React.FC<{
  candidate: FoodCandidate;
  isFavorite: boolean;
  t: Translator;
  onToggleFavorite: () => void;
  onLog: () => void;
  onDelete?: () => void;
}> = ({ candidate, isFavorite, t, onToggleFavorite, onLog, onDelete }) => (
  <div className="card row" style={{ padding: '10px 12px' }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 600, fontSize: '0.94rem', wordBreak: 'break-word' }}>
        {candidate.name}
      </div>
      {candidate.brand && <div className="muted text-xs truncate">{candidate.brand}</div>}
      <div className="muted text-xs" style={{ marginTop: 2 }}>
        {t(
          'food_per_100g_summary',
          formatNumber(candidate.kcalPer100g, 0),
          formatNumber(candidate.proteinPer100g),
          formatNumber(candidate.fatPer100g),
          formatNumber(candidate.carbsPer100g),
        )}
      </div>
      <div className="chip-wrap" style={{ gap: 6, marginTop: 4 }}>
        <span className="tag tag-secondary">{t(foodSourceLabelKey(candidate.sourceType))}</span>
        {candidate.fromCache && <span className="tag tag-secondary">{t('source_cache')}</span>}
      </div>
    </div>
    <button
      type="button"
      className={`icon-btn icon-btn-sm ${isFavorite ? 'text-primary' : ''}`}
      aria-label={t('cd_favorite')}
      onClick={onToggleFavorite}
    >
      {isFavorite ? <IconStar size={18} /> : <IconStarOutline size={18} />}
    </button>
    <button
      type="button"
      className="btn btn-tonal"
      style={{ minHeight: 36, padding: '6px 12px', fontSize: '0.82rem' }}
      onClick={onLog}
    >
      {t('btn_add_to_diary')}
    </button>
    {onDelete && (
      <button
        type="button"
        className="icon-btn icon-btn-sm"
        aria-label={t('cd_delete')}
        title={t('cd_delete')}
        onClick={onDelete}
      >
        <IconDelete size={18} />
      </button>
    )}
  </div>
);

const CustomFoodDialog: React.FC<{
  title: string;
  initialFood: CustomFood | null;
  t: Translator;
  onDismiss: () => void;
  onSave: (
    name: string,
    kcal: number,
    protein: number,
    fat: number,
    carbs: number,
    portionName: string,
    portionGrams: number | null,
  ) => void;
}> = ({ title, initialFood, t, onDismiss, onSave }) => {
  const [name, setName] = useState(initialFood?.name ?? '');
  const [kcalText, setKcalText] = useState(
    initialFood ? formatNumber(initialFood.kcalPer100g) : '',
  );
  const [proteinText, setProteinText] = useState(
    initialFood ? formatNumber(initialFood.proteinPer100g) : '0',
  );
  const [fatText, setFatText] = useState(initialFood ? formatNumber(initialFood.fatPer100g) : '0');
  const [carbsText, setCarbsText] = useState(
    initialFood ? formatNumber(initialFood.carbsPer100g) : '0',
  );
  const [portionGramsText, setPortionGramsText] = useState(
    initialFood?.portionGrams && initialFood.portionGrams > 0
      ? formatNumber(initialFood.portionGrams)
      : '',
  );
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleSave = () => {
    const trimmedName = name.trim();
    const k = parseNonNegativeDouble(kcalText);
    const p = proteinText.trim() === '' ? 0 : parseNonNegativeDouble(proteinText);
    const f = fatText.trim() === '' ? 0 : parseNonNegativeDouble(fatText);
    const c = carbsText.trim() === '' ? 0 : parseNonNegativeDouble(carbsText);
    const trimmedPortion = portionGramsText.trim();
    const parsedPortionGrams = trimmedPortion === '' ? null : parsePortionGrams(trimmedPortion);
    if (
      !trimmedName ||
      k === null ||
      p === null ||
      f === null ||
      c === null ||
      (trimmedPortion !== '' && parsedPortionGrams === null)
    ) {
      setErrorText(t('error_invalid_numbers'));
      return;
    }
    // Preserve legacy portionName if present; never delete stored name.
    onSave(trimmedName, k, p, f, c, initialFood?.portionName ?? '', parsedPortionGrams);
  };

  return (
    <Modal
      title={title}
      onDismiss={onDismiss}
      actions={
        <>
          <button type="button" className="btn btn-text" onClick={onDismiss}>
            {t('btn_cancel')}
          </button>
          <button type="button" className="btn btn-text" onClick={handleSave}>
            {t('btn_save')}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">{t('label_food_name_required')}</span>
        <div className="field-input-wrap">
          <input
            type="text"
            className="field-input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrorText(null);
            }}
            autoFocus
          />
        </div>
      </label>
      <label className="field">
        <span className="field-label">{t('label_kcal_100g_required')}</span>
        <div className="field-input-wrap">
          <input
            type="text"
            inputMode="decimal"
            className="field-input"
            value={kcalText}
            onChange={(e) => {
              setKcalText(e.target.value);
              setErrorText(null);
            }}
          />
        </div>
      </label>
      <label className="field">
        <span className="field-label">{t('label_protein_100g')}</span>
        <div className="field-input-wrap">
          <input
            type="text"
            inputMode="decimal"
            className="field-input"
            value={proteinText}
            onChange={(e) => {
              setProteinText(e.target.value);
              setErrorText(null);
            }}
          />
        </div>
      </label>
      <label className="field">
        <span className="field-label">{t('label_fat_100g')}</span>
        <div className="field-input-wrap">
          <input
            type="text"
            inputMode="decimal"
            className="field-input"
            value={fatText}
            onChange={(e) => {
              setFatText(e.target.value);
              setErrorText(null);
            }}
          />
        </div>
      </label>
      <label className="field">
        <span className="field-label">{t('label_carbs_100g')}</span>
        <div className="field-input-wrap">
          <input
            type="text"
            inputMode="decimal"
            className="field-input"
            value={carbsText}
            onChange={(e) => {
              setCarbsText(e.target.value);
              setErrorText(null);
            }}
          />
        </div>
      </label>
      <label className="field">
        <span className="field-label">{t('label_portion_grams_optional')}</span>
        <div className="field-input-wrap">
          <input
            type="text"
            inputMode="decimal"
            className="field-input"
            placeholder="50"
            value={portionGramsText}
            onChange={(e) => {
              setPortionGramsText(e.target.value);
              setErrorText(null);
            }}
          />
        </div>
      </label>
      {errorText && <div className="field-error">{errorText}</div>}
    </Modal>
  );
};

const LogCandidateGramsDialog: React.FC<{
  candidate: FoodCandidate;
  t: Translator;
  onDismiss: () => void;
  onConfirm: (resolved: ResolvedPortionAmount) => void;
}> = ({ candidate, t, onDismiss, onConfirm }) => {
  const hasInitialPortion = Boolean(candidate.portionGrams && candidate.portionGrams > 0);
  const hasDbPortion =
    hasInitialPortion &&
    !candidate.fromCache &&
    (candidate.sourceType === FoodSource.USDA ||
      candidate.sourceType === FoodSource.OPEN_FOOD_FACTS);

  const [usePortionMode, setUsePortionMode] = useState(false);
  const [gramsText, setGramsText] = useState(
    formatNumber(candidate.lastGrams > 0 ? candidate.lastGrams : 100),
  );
  const [portionCountText, setPortionCountText] = useState('1');
  const [portionGramsText, setPortionGramsText] = useState(
    hasInitialPortion && candidate.portionGrams ? formatNumber(candidate.portionGrams) : '',
  );
  const [errorText, setErrorText] = useState<string | null>(null);

  const resolved = resolvePortionAmount({
    usePortionMode,
    gramsText,
    portionCountText,
    portionGramsText,
    preservedPortionName: candidate.portionName ?? '',
  });
  const parsedGrams = resolved?.grams ?? 0;
  const preview = calculateMacros(
    parsedGrams,
    candidate.kcalPer100g,
    candidate.proteinPer100g,
    candidate.fatPer100g,
    candidate.carbsPer100g,
  );

  const handleConfirm = () => {
    if (!resolved) {
      setErrorText(usePortionMode ? t('portion_error_invalid') : t('error_invalid_numbers'));
    } else {
      onConfirm(resolved);
    }
  };

  return (
    <Modal
      title={t('dialog_log_custom_food_title', candidate.name)}
      onDismiss={onDismiss}
      actions={
        <>
          <button type="button" className="btn btn-text" onClick={onDismiss}>
            {t('btn_cancel')}
          </button>
          <button type="button" className="btn btn-text" onClick={handleConfirm}>
            {t('btn_add')}
          </button>
        </>
      }
    >
      <div className="chip-wrap" style={{ gap: 6 }}>
        <span className="tag tag-secondary">{t(foodSourceLabelKey(candidate.sourceType))}</span>
        {candidate.fromCache && <span className="tag tag-secondary">{t('source_cache')}</span>}
      </div>

      <PortionAmountInput
        usePortionMode={usePortionMode}
        onUsePortionModeChange={(next) => {
          setUsePortionMode(next);
          setErrorText(null);
        }}
        gramsText={gramsText}
        onGramsTextChange={(next) => {
          setGramsText(next);
          setErrorText(null);
        }}
        portionCountText={portionCountText}
        onPortionCountTextChange={(next) => {
          setPortionCountText(next);
          setErrorText(null);
        }}
        portionGramsText={portionGramsText}
        onPortionGramsTextChange={(next) => {
          setPortionGramsText(next);
          setErrorText(null);
        }}
        hadInitialPortion={hasInitialPortion}
        hasDbPortion={hasDbPortion}
        autoFocusGrams
        t={t}
      />

      <div className="banner-info">
        <div className="text-xs" style={{ fontWeight: 600 }}>
          {t('preview_calculated_title', formatNumber(parsedGrams))}
        </div>
        <div style={{ fontWeight: 700, marginTop: 2 }}>
          {formatNumber(preview.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
          {formatNumber(preview.protein)} • {t('macro_fat_short')} {formatNumber(preview.fat)} •{' '}
          {t('macro_carbs_short')} {formatNumber(preview.carbs)}
        </div>
      </div>

      {errorText && <div className="field-error">{errorText}</div>}
    </Modal>
  );
};
