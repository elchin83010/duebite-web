import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconAi, IconCamera, IconDelete } from '../../components/Icons';
import { Modal } from '../../components/Modal';
import type { FoodRepository } from '../../data/foodRepository';
import {
  buildFallbackDraft,
  type AiFoodResolver,
  type AiResolvedFoodDraft,
} from '../../domain/aiFoodResolver';
import {
  calculateMacros,
  formatNumber,
  parseNonNegativeDouble,
  parsePositiveDouble,
} from '../../domain/nutritionCalculator';
import {
  ALL_MEAL_TYPES,
  FoodSource,
  foodSourceLabelKey,
  mealTypeLabelKey,
  normalizeMealType,
  type DiaryEntry,
  type FoodCandidate,
  type MealTypeValue,
} from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import type { SupportedLanguage } from '../../i18n/strings';
import type {
  DetectedAiFood,
  GeminiErrorReason,
  GeminiFoodClient,
} from '../../network/geminiFoodClient';
import {
  ACCEPTED_IMAGE_ACCEPT,
  canReadClipboardImages,
  extractImageFromDataTransfer,
  isSupportedImageFile,
  prepareScaledJpeg,
  readImageFromClipboard,
} from '../../util/imageUtils';
import { SwapDatabaseFoodDialog } from '../SwapDatabaseFoodDialog';

const OVERALL_ANALYSIS_TIMEOUT_MS = 90_000;

interface AiFoodAnalyzeDialogProps {
  selectedDateKey: string;
  initialMealType: MealTypeValue;
  geminiApiKey: string;
  geminiModel: string;
  usdaApiKey: string;
  languageTag: SupportedLanguage;
  geminiClient: GeminiFoodClient;
  aiFoodResolver: AiFoodResolver;
  foodRepository: FoodRepository;
  t: Translator;
  onDismiss: () => void;
  onSaveEntries: (entries: DiaryEntry[], usedCandidates: FoodCandidate[]) => void;
}

function mapGeminiError(
  reason: GeminiErrorReason,
  httpCode: number | undefined,
  t: Translator,
): string {
  switch (reason) {
    case 'INVALID_API_KEY':
      return t('ai_error_invalid_key');
    case 'MODEL_UNAVAILABLE':
      return t('ai_error_model_unavailable');
    case 'RATE_LIMITED':
      return t('ai_rate_limit_error');
    case 'BAD_REQUEST':
      return t('ai_error_bad_request');
    case 'SERVER_UNAVAILABLE':
      return httpCode
        ? t('ai_error_server_unavailable_code', httpCode)
        : t('ai_error_server_unavailable');
    case 'TIMEOUT':
      return t('ai_error_timeout');
    case 'NETWORK':
      return t('ai_error_network');
    case 'EMPTY_OR_INVALID_RESPONSE':
      return t('ai_error_invalid_response');
    default:
      return t('ai_error_unknown');
  }
}

export const AiFoodAnalyzeDialog: React.FC<AiFoodAnalyzeDialogProps> = ({
  selectedDateKey,
  initialMealType,
  geminiApiKey,
  geminiModel,
  usdaApiKey,
  languageTag,
  geminiClient,
  aiFoodResolver,
  foodRepository,
  t,
  onDismiss,
  onSaveEntries,
}) => {
  const [inputText, setInputText] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<AiResolvedFoodDraft[] | null>(null);
  const [swapTargetId, setSwapTargetId] = useState<number | null>(null);
  const [showAddFromDbDialog, setShowAddFromDbDialog] = useState(false);
  const [selectedMealType, setSelectedMealType] = useState<MealTypeValue>(
    normalizeMealType(initialMealType),
  );

  const nextLocalIdRef = useRef(1000);
  const dragDepthRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const supportsClipboardButton = useMemo(() => canReadClipboardImages(), []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl(null);
      return;
    }
    if (typeof URL.createObjectURL !== 'function') {
      setPhotoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(url);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    };
  }, [photoFile]);

  const attachImageFile = useCallback(
    (file: File) => {
      if (!isSupportedImageFile(file, file.name)) {
        setErrorText(t('ai_error_unsupported_image'));
        return;
      }
      setPhotoFile(file);
      setErrorText(null);
    },
    [t],
  );

  // Ctrl+V paste listener on Step 1 — only intercepts when clipboard has an image;
  // normal text paste into textarea works untouched.
  useEffect(() => {
    if (drafts !== null) return;

    const handlePaste = (e: ClipboardEvent) => {
      if (isAnalyzing) return;
      const { file, hadUnsupportedFile } = extractImageFromDataTransfer(e.clipboardData);
      if (file) {
        e.preventDefault();
        attachImageFile(file);
      } else if (hadUnsupportedFile) {
        e.preventDefault();
        setErrorText(t('ai_error_unsupported_image'));
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [drafts, isAnalyzing, attachImageFile, t]);

  const cancelAndDismiss = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsAnalyzing(false);
    onDismiss();
  };

  const handlePhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (file) {
      attachImageFile(file);
    }
  };

  const handlePasteButtonClick = async () => {
    if (isAnalyzing) return;
    const res = await readImageFromClipboard();
    if (res.status === 'ok') {
      attachImageFile(res.file);
    } else if (res.status === 'unsupported_type') {
      setErrorText(t('ai_error_unsupported_image'));
    } else if (res.status === 'no_image') {
      setErrorText(t('ai_error_clipboard_no_image'));
    } else {
      setErrorText(t('ai_error_clipboard_denied'));
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isAnalyzing) return;
    dragDepthRef.current += 1;
    setIsDraggingOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isAnalyzing) return;
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    if (!isDraggingOver) setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingOver(false);
    if (isAnalyzing) return;
    const { file, hadUnsupportedFile } = extractImageFromDataTransfer(e.dataTransfer);
    if (file) {
      attachImageFile(file);
    } else if (hadUnsupportedFile) {
      setErrorText(t('ai_error_unsupported_image'));
    }
  };

  const runAnalysis = async () => {
    if (isAnalyzing) return;
    if (!geminiApiKey.trim()) {
      setErrorText(t('ai_missing_key'));
      return;
    }
    const text = inputText.trim();
    if (!text && !photoFile) {
      setErrorText(t('ai_no_input_error'));
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsAnalyzing(true);
    setErrorText(null);

    let detectedFromGemini: DetectedAiFood[] | null = null;
    let timedOutOverall = false;
    const overallTimer = window.setTimeout(() => {
      timedOutOverall = true;
      controller.abort();
    }, OVERALL_ANALYSIS_TIMEOUT_MS);

    try {
      let jpegBase64: string | null = null;
      if (photoFile) {
        const prepared = await prepareScaledJpeg(photoFile);
        if (!prepared) {
          setErrorText(t('ai_error_photo_read'));
          return;
        }
        jpegBase64 = prepared.base64;
      }

      const res = await geminiClient.recognizeFoods({
        apiKey: geminiApiKey,
        modelName: geminiModel,
        userText: text,
        jpegBase64,
        languageTag,
        signal: controller.signal,
      });

      if (res.kind === 'missing_api_key') {
        setErrorText(t('ai_missing_key'));
        return;
      }
      if (res.kind === 'failure') {
        setErrorText(mapGeminiError(res.reason, res.httpCode, t));
        return;
      }
      if (res.items.length === 0) {
        setErrorText(t('ai_no_items_found'));
        return;
      }

      detectedFromGemini = res.items;
      const resolved = await aiFoodResolver.resolveAll(res.items, usdaApiKey, controller.signal);
      setDrafts(resolved);
    } catch {
      if (timedOutOverall) {
        if (detectedFromGemini && detectedFromGemini.length > 0) {
          setDrafts(detectedFromGemini.map((item, idx) => buildFallbackDraft(idx, item)));
        } else {
          setErrorText(t('ai_error_timeout'));
        }
      } else if (!controller.signal.aborted) {
        setErrorText(t('ai_error_unknown'));
      }
    } finally {
      window.clearTimeout(overallTimer);
      setIsAnalyzing(false);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const reviewTotals = useMemo(() => {
    if (!drafts) return { kcal: 0, protein: 0, fat: 0, carbs: 0 };
    let kcal = 0;
    let protein = 0;
    let fat = 0;
    let carbs = 0;
    for (const d of drafts) {
      const m = calculateMacros(
        parsePositiveDouble(d.gramsText) ?? 0,
        parseNonNegativeDouble(d.kcalText) ?? 0,
        parseNonNegativeDouble(d.proteinText) ?? 0,
        parseNonNegativeDouble(d.fatText) ?? 0,
        parseNonNegativeDouble(d.carbsText) ?? 0,
      );
      kcal += m.kcal;
      protein += m.protein;
      fat += m.fat;
      carbs += m.carbs;
    }
    return { kcal, protein, fat, carbs };
  }, [drafts]);

  const handleAddManualDraft = () => {
    const id = nextLocalIdRef.current++;
    setDrafts((prev) => [
      ...(prev ?? []),
      {
        localId: id,
        foodName: '',
        searchQuery: '',
        gramsText: '100',
        kcalText: '',
        proteinText: '0',
        fatText: '0',
        carbsText: '0',
        sourceType: FoodSource.MANUAL,
        fromCache: false,
        matchedDbName: null,
        matchedCandidate: null,
        isApprox: false,
        isWeakMatch: false,
        topSuggestions: [],
        aiFallbackKcal: '0',
        aiFallbackProtein: '0',
        aiFallbackFat: '0',
        aiFallbackCarbs: '0',
      },
    ]);
    setErrorText(null);
  };

  const handleAddCandidateDraft = (chosen: FoodCandidate) => {
    const id = nextLocalIdRef.current++;
    setDrafts((prev) => [
      ...(prev ?? []),
      {
        localId: id,
        foodName: chosen.name,
        searchQuery: chosen.name,
        gramsText: formatNumber(chosen.lastGrams > 0 ? chosen.lastGrams : 100),
        kcalText: formatNumber(chosen.kcalPer100g),
        proteinText: formatNumber(chosen.proteinPer100g),
        fatText: formatNumber(chosen.fatPer100g),
        carbsText: formatNumber(chosen.carbsPer100g),
        sourceType: chosen.sourceType,
        fromCache: chosen.fromCache,
        matchedDbName:
          chosen.sourceType === FoodSource.USDA || chosen.sourceType === FoodSource.OPEN_FOOD_FACTS
            ? chosen.name
            : null,
        matchedCandidate: chosen,
        isApprox: false,
        isWeakMatch: false,
        topSuggestions: [],
        aiFallbackKcal: '0',
        aiFallbackProtein: '0',
        aiFallbackFat: '0',
        aiFallbackCarbs: '0',
      },
    ]);
    setShowAddFromDbDialog(false);
    setErrorText(null);
  };

  const handleSaveAll = () => {
    if (!drafts || drafts.length === 0) return;
    const validatedEntries: DiaryEntry[] = [];
    const usedCandidates: FoodCandidate[] = [];

    for (const d of drafts) {
      const name = d.foodName.trim();
      const g = parsePositiveDouble(d.gramsText);
      const k = parseNonNegativeDouble(d.kcalText);
      const p = d.proteinText.trim() === '' ? 0 : parseNonNegativeDouble(d.proteinText);
      const f = d.fatText.trim() === '' ? 0 : parseNonNegativeDouble(d.fatText);
      const c = d.carbsText.trim() === '' ? 0 : parseNonNegativeDouble(d.carbsText);
      if (!name || g === null || k === null || p === null || f === null || c === null) {
        setErrorText(t('error_invalid_numbers'));
        return;
      }
      validatedEntries.push({
        dateKey: selectedDateKey,
        foodName: name,
        grams: g,
        kcalPer100g: k,
        proteinPer100g: p,
        fatPer100g: f,
        carbsPer100g: c,
        sourceType: d.sourceType,
        isApprox: d.isApprox,
        createdAt: Date.now(),
        mealType: selectedMealType,
        dbProductName: d.matchedDbName ?? '',
        barcode: d.matchedCandidate?.barcode ?? '',
      });
      if (d.matchedCandidate) {
        usedCandidates.push(d.matchedCandidate);
      }
    }
    onSaveEntries(validatedEntries, usedCandidates);
  };

  const swapDraft = drafts?.find((d) => d.localId === swapTargetId) ?? null;

  if (!drafts) {
    return (
      <Modal
        title={t('ai_dialog_title')}
        onDismiss={cancelAndDismiss}
        dismissible={!isAnalyzing}
        actions={
          <>
            <button type="button" className="btn btn-text" onClick={cancelAndDismiss}>
              {t('btn_cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isAnalyzing}
              onClick={() => void runAnalysis()}
            >
              <IconAi size={16} />
              {errorText && !isAnalyzing ? t('btn_retry') : t('ai_btn_analyze')}
            </button>
          </>
        }
      >
        <div className="banner-info">{t('ai_privacy_note')}</div>

        {!geminiApiKey.trim() && <div className="field-error">{t('ai_missing_key')}</div>}

        <textarea
          className="field-textarea"
          value={inputText}
          onChange={(e) => {
            setInputText(e.target.value);
            setErrorText(null);
          }}
          placeholder={t('ai_input_hint')}
          disabled={isAnalyzing}
          rows={3}
        />

        <input
          ref={cameraInputRef}
          type="file"
          accept={ACCEPTED_IMAGE_ACCEPT}
          capture="environment"
          style={{ display: 'none' }}
          onChange={handlePhotoSelected}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept={ACCEPTED_IMAGE_ACCEPT}
          style={{ display: 'none' }}
          onChange={handlePhotoSelected}
        />

        {/* Drag-and-drop & clipboard paste zone */}
        <div
          className={`dropzone ${isDraggingOver ? 'dragging' : ''}`}
          data-testid="ai-photo-dropzone"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <div className="text-xs muted" style={{ marginBottom: 8 }}>
            {isDraggingOver ? t('ai_dropzone_active') : t('ai_dropzone_hint')}
          </div>
          <div className="chip-wrap" style={{ justifyContent: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-outlined"
              disabled={isAnalyzing}
              onClick={() => cameraInputRef.current?.click()}
            >
              <IconCamera size={18} />
              {t('ai_take_photo')}
            </button>
            <button
              type="button"
              className="btn btn-outlined"
              disabled={isAnalyzing}
              onClick={() => galleryInputRef.current?.click()}
            >
              {t('ai_pick_photo')}
            </button>
            {supportsClipboardButton && (
              <button
                type="button"
                className="btn btn-outlined"
                disabled={isAnalyzing}
                onClick={() => void handlePasteButtonClick()}
              >
                {t('ai_paste_photo')}
              </button>
            )}
          </div>
        </div>

        {photoFile && (
          <div className="surface-tonal stack-sm" style={{ padding: 10 }}>
            <div className="row-between">
              <span className="text-primary text-sm truncate" style={{ fontWeight: 600 }}>
                {t('ai_photo_attached')}
                {photoFile.name ? ` · ${photoFile.name}` : ''}
              </span>
              <button
                type="button"
                className="btn btn-text"
                disabled={isAnalyzing}
                onClick={() => setPhotoFile(null)}
              >
                {t('btn_clear')}
              </button>
            </div>
            {photoPreviewUrl && (
              <img
                src={photoPreviewUrl}
                alt={t('ai_photo_attached')}
                style={{
                  width: '100%',
                  maxHeight: 160,
                  objectFit: 'cover',
                  borderRadius: 8,
                }}
              />
            )}
          </div>
        )}

        {isAnalyzing && (
          <div className="row" style={{ padding: '6px 0' }}>
            <span className="spinner" />
            <span className="text-sm">{t('ai_analyzing')}</span>
          </div>
        )}

        {errorText && <div className="field-error">{errorText}</div>}
      </Modal>
    );
  }

  return (
    <>
      <Modal
        title={t('ai_review_title')}
        onDismiss={onDismiss}
        actions={
          <>
            <button
              type="button"
              className="btn btn-text"
              onClick={() => {
                setDrafts(null);
                setErrorText(null);
              }}
            >
              {t('ai_back_to_input')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={drafts.length === 0}
              onClick={handleSaveAll}
            >
              {t('ai_btn_save_all', drafts.length)}
            </button>
          </>
        }
      >
        <div className="muted text-xs">{t('ai_review_hint')}</div>

        <div className="chip-row">
          {ALL_MEAL_TYPES.map((meal) => (
            <button
              key={meal}
              type="button"
              className={`chip ${selectedMealType === meal ? 'selected' : ''}`}
              onClick={() => setSelectedMealType(meal)}
            >
              {t(mealTypeLabelKey(meal))}
            </button>
          ))}
        </div>

        {/* Live total across all draft items */}
        <div className="banner-info" data-testid="ai-review-total">
          <div className="text-xs" style={{ fontWeight: 600 }}>
            {t('ai_review_total', drafts.length)}
          </div>
          <div style={{ fontWeight: 700, marginTop: 2 }}>
            {formatNumber(reviewTotals.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
            {formatNumber(reviewTotals.protein)} • {t('macro_fat_short')}{' '}
            {formatNumber(reviewTotals.fat)} • {t('macro_carbs_short')}{' '}
            {formatNumber(reviewTotals.carbs)}
          </div>
        </div>

        {drafts.map((draft) => (
          <AiEditableDraftCard
            key={draft.localId}
            draft={draft}
            t={t}
            onChange={(updated) => {
              setDrafts((prev) =>
                prev ? prev.map((it) => (it.localId === updated.localId ? updated : it)) : prev,
              );
              setErrorText(null);
            }}
            onPickSuggestion={(candidate) => {
              setDrafts((prev) =>
                prev
                  ? prev.map((it) =>
                      it.localId === draft.localId
                        ? {
                            ...it,
                            kcalText: formatNumber(candidate.kcalPer100g),
                            proteinText: formatNumber(candidate.proteinPer100g),
                            fatText: formatNumber(candidate.fatPer100g),
                            carbsText: formatNumber(candidate.carbsPer100g),
                            sourceType: candidate.sourceType,
                            fromCache: candidate.fromCache,
                            matchedDbName: candidate.name,
                            matchedCandidate: candidate,
                            isApprox: true,
                          }
                        : it,
                    )
                  : prev,
              );
            }}
            onPickAiEstimate={() => {
              setDrafts((prev) =>
                prev
                  ? prev.map((it) =>
                      it.localId === draft.localId
                        ? {
                            ...it,
                            kcalText: it.aiFallbackKcal,
                            proteinText: it.aiFallbackProtein,
                            fatText: it.aiFallbackFat,
                            carbsText: it.aiFallbackCarbs,
                            sourceType: FoodSource.AI_ESTIMATE,
                            fromCache: false,
                            matchedDbName: null,
                            matchedCandidate: null,
                            isApprox: true,
                          }
                        : it,
                    )
                  : prev,
              );
            }}
            onSwapDb={() => setSwapTargetId(draft.localId)}
            onRemove={() => {
              setDrafts((prev) => (prev ? prev.filter((it) => it.localId !== draft.localId) : null));
            }}
          />
        ))}

        {/* Add additional products before saving */}
        <div className="grid-2">
          <button
            type="button"
            className="btn btn-outlined"
            onClick={() => setShowAddFromDbDialog(true)}
          >
            {t('ai_btn_add_from_db')}
          </button>
          <button type="button" className="btn btn-outlined" onClick={handleAddManualDraft}>
            {t('ai_btn_add_manual')}
          </button>
        </div>

        {errorText && <div className="field-error">{errorText}</div>}
      </Modal>

      {swapTargetId !== null && swapDraft && (
        <SwapDatabaseFoodDialog
          initialQuery={swapDraft.searchQuery || swapDraft.foodName}
          usdaApiKey={usdaApiKey}
          foodRepository={foodRepository}
          t={t}
          onDismiss={() => setSwapTargetId(null)}
          onSelect={(chosen) => {
            setDrafts((prev) =>
              prev
                ? prev.map((it) =>
                    it.localId === swapTargetId
                      ? {
                          ...it,
                          kcalText: formatNumber(chosen.kcalPer100g),
                          proteinText: formatNumber(chosen.proteinPer100g),
                          fatText: formatNumber(chosen.fatPer100g),
                          carbsText: formatNumber(chosen.carbsPer100g),
                          sourceType: chosen.sourceType,
                          fromCache: chosen.fromCache,
                          matchedDbName: chosen.name,
                          matchedCandidate: chosen,
                          isApprox: it.isApprox,
                        }
                      : it,
                  )
                : prev,
            );
            setSwapTargetId(null);
          }}
        />
      )}

      {showAddFromDbDialog && (
        <SwapDatabaseFoodDialog
          initialQuery=""
          usdaApiKey={usdaApiKey}
          foodRepository={foodRepository}
          t={t}
          onDismiss={() => setShowAddFromDbDialog(false)}
          onSelect={handleAddCandidateDraft}
        />
      )}
    </>
  );
};

const AiEditableDraftCard: React.FC<{
  draft: AiResolvedFoodDraft;
  t: Translator;
  onChange: (updated: AiResolvedFoodDraft) => void;
  onPickSuggestion: (candidate: FoodCandidate) => void;
  onPickAiEstimate: () => void;
  onSwapDb: () => void;
  onRemove: () => void;
}> = ({ draft, t, onChange, onPickSuggestion, onPickAiEstimate, onSwapDb, onRemove }) => {
  const preview = calculateMacros(
    parsePositiveDouble(draft.gramsText) ?? 0,
    parseNonNegativeDouble(draft.kcalText) ?? 0,
    parseNonNegativeDouble(draft.proteinText) ?? 0,
    parseNonNegativeDouble(draft.fatText) ?? 0,
    parseNonNegativeDouble(draft.carbsText) ?? 0,
  );

  return (
    <div className="card-subtle stack-sm" style={{ padding: 10 }}>
      <div className="row-between">
        <div className="chip-wrap" style={{ gap: 4 }}>
          {draft.isApprox && <span className="tag tag-highlight">{t('badge_approx_short')}</span>}
          <span
            className={`tag ${
              draft.sourceType === FoodSource.AI_ESTIMATE ? 'tag-highlight' : 'tag-secondary'
            }`}
          >
            {t(foodSourceLabelKey(draft.sourceType))}
          </span>
          {draft.fromCache && <span className="tag tag-secondary">{t('source_cache')}</span>}
        </div>
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          aria-label={t('cd_delete')}
          onClick={onRemove}
        >
          <IconDelete size={16} />
        </button>
      </div>

      {draft.matchedDbName ? (
        <div className="text-primary text-xs">{t('ai_db_matched', draft.matchedDbName)}</div>
      ) : draft.sourceType === FoodSource.AI_ESTIMATE ? (
        <div className="text-tertiary text-xs">
          {draft.isWeakMatch && draft.topSuggestions.length > 0
            ? t('ai_weak_match_note')
            : t('ai_not_in_db_note')}
        </div>
      ) : null}

      {draft.isWeakMatch && draft.topSuggestions.length > 0 && (
        <div className="chip-wrap" style={{ gap: 6 }}>
          <button
            type="button"
            className={`chip ${draft.sourceType === FoodSource.AI_ESTIMATE ? 'selected' : ''}`}
            onClick={onPickAiEstimate}
          >
            {t('source_ai')} ({draft.aiFallbackKcal})
          </button>
          {draft.topSuggestions.map((cand) => (
            <button
              key={cand.cacheKey}
              type="button"
              className={`chip ${draft.matchedCandidate?.cacheKey === cand.cacheKey ? 'selected' : ''}`}
              onClick={() => onPickSuggestion(cand)}
              style={{ maxWidth: '100%' }}
            >
              <span className="truncate">
                {cand.name} ({formatNumber(cand.kcalPer100g, 0)})
              </span>
            </button>
          ))}
        </div>
      )}

      <label className="field">
        <span className="field-label">{t('label_food_name_required')}</span>
        <div className="field-input-wrap">
          <input
            type="text"
            className="field-input"
            value={draft.foodName}
            onChange={(e) => onChange({ ...draft, foodName: e.target.value })}
          />
        </div>
      </label>

      <div className="grid-2">
        <label className="field">
          <span className="field-label">{t('label_grams_required')}</span>
          <div className="field-input-wrap">
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              value={draft.gramsText}
              onChange={(e) => onChange({ ...draft, gramsText: e.target.value })}
            />
          </div>
        </label>
        <label className="field">
          <span className="field-label">{t('macro_kcal_short')} / 100</span>
          <div className="field-input-wrap">
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              value={draft.kcalText}
              onChange={(e) => onChange({ ...draft, kcalText: e.target.value })}
            />
          </div>
        </label>
      </div>

      <div className="grid-3">
        <label className="field">
          <span className="field-label">{t('macro_protein_short')} / 100</span>
          <div className="field-input-wrap">
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              value={draft.proteinText}
              onChange={(e) => onChange({ ...draft, proteinText: e.target.value })}
            />
          </div>
        </label>
        <label className="field">
          <span className="field-label">{t('macro_fat_short')} / 100</span>
          <div className="field-input-wrap">
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              value={draft.fatText}
              onChange={(e) => onChange({ ...draft, fatText: e.target.value })}
            />
          </div>
        </label>
        <label className="field">
          <span className="field-label">{t('macro_carbs_short')} / 100</span>
          <div className="field-input-wrap">
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              value={draft.carbsText}
              onChange={(e) => onChange({ ...draft, carbsText: e.target.value })}
            />
          </div>
        </label>
      </div>

      <div className="row-between">
        <span className="text-xs" style={{ fontWeight: 700 }}>
          {formatNumber(preview.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
          {formatNumber(preview.protein)} • {t('macro_fat_short')} {formatNumber(preview.fat)} •{' '}
          {t('macro_carbs_short')} {formatNumber(preview.carbs)}
        </span>
        <button type="button" className="btn btn-text" onClick={onSwapDb}>
          {t('ai_btn_swap_db')}
        </button>
      </div>
    </div>
  );
};
