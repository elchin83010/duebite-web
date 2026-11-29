import React, { useState } from 'react';
import { Modal } from '../components/Modal';
import type { FoodRepository } from '../data/foodRepository';
import { formatNumber } from '../domain/nutritionCalculator';
import { foodSourceLabelKey, type FoodCandidate } from '../domain/types';
import type { Translator } from '../i18n/locale';

interface SwapDatabaseFoodDialogProps {
  initialQuery: string;
  usdaApiKey: string;
  foodRepository: FoodRepository;
  t: Translator;
  onDismiss: () => void;
  onSelect: (candidate: FoodCandidate) => void;
}

export const SwapDatabaseFoodDialog: React.FC<SwapDatabaseFoodDialogProps> = ({
  initialQuery,
  usdaApiKey,
  foodRepository,
  t,
  onDismiss,
  onSelect,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [isLoading, setIsLoading] = useState(false);
  const [items, setItems] = useState<FoodCandidate[]>([]);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q || isLoading) return;
    setIsLoading(true);
    setSearchedOnce(true);
    try {
      const res = await foodRepository.searchFoods(q, usdaApiKey, { includeRemote: true });
      setItems(res.items);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      title={t('ai_btn_swap_db')}
      onDismiss={onDismiss}
      actions={
        <button type="button" className="btn btn-text" onClick={onDismiss}>
          {t('btn_cancel')}
        </button>
      }
    >
      <form className="row" onSubmit={runSearch}>
        <div className="field-input-wrap" style={{ flex: 1 }}>
          <input
            type="search"
            className="field-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search_foods_hint')}
            autoFocus
          />
        </div>
        <button
          type="submit"
          className="btn btn-tonal"
          disabled={isLoading || !query.trim()}
        >
          {t('btn_search')}
        </button>
      </form>

      {isLoading ? (
        <div className="row" style={{ justifyContent: 'center', padding: '16px 0' }}>
          <span className="spinner" />
          <span className="text-sm">{t('foods_searching')}</span>
        </div>
      ) : searchedOnce && items.length === 0 ? (
        <div className="muted text-sm">{t('foods_search_empty')}</div>
      ) : (
        <div className="stack-sm">
          {items.map((candidate) => (
            <button
              key={candidate.cacheKey}
              type="button"
              className="surface-tonal"
              style={{
                textAlign: 'left',
                border: 'none',
                padding: '10px 12px',
                cursor: 'pointer',
                width: '100%',
              }}
              onClick={() => onSelect(candidate)}
            >
              <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>{candidate.name}</div>
              <div className="muted text-xs" style={{ marginTop: 2 }}>
                {t(foodSourceLabelKey(candidate.sourceType))} •{' '}
                {t(
                  'food_per_100g_summary',
                  formatNumber(candidate.kcalPer100g, 0),
                  formatNumber(candidate.proteinPer100g),
                  formatNumber(candidate.fatPer100g),
                  formatNumber(candidate.carbsPer100g),
                )}
              </div>
            </button>
          ))}
          {items.length > 0 && (
            <div className="attribution-footer">{t('foods_attribution_note')}</div>
          )}
        </div>
      )}
    </Modal>
  );
};
