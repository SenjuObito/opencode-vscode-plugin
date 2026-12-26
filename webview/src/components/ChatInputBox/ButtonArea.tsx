import { useCallback, useMemo, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { ButtonAreaProps, PermissionMode, ReasoningEffort } from './types';
import { OPENCODE_DEFAULT_MODEL_ID, getAvailableReasoningLevels, isKnownNonReasoningModel } from './types';
import { ModelSelect, ModeSelect, ReasoningSelect } from './selectors';
import { useCliModels } from '../../hooks/providers/useCliModels';
import { useToolbarSelectorCompact } from './hooks/useToolbarSelectorCompact';
import { resolveProviderModels } from './resolveProviderModels';
import { getFirstPreferredModelId } from './modelSelectUtils';

/**
 * ButtonArea - Bottom toolbar component
 * Contains mode selector, model selector, send/stop button
 */
export const ButtonArea = ({
  disabled = false,
  hasInputContent = false,
  isLoading = false,
  selectedModel = OPENCODE_DEFAULT_MODEL_ID,
  permissionMode = 'default',
  currentProvider = 'opencode',
  reasoningEffort = 'default',
  onSubmit,
  onStop,
  onModeSelect,
  onModelSelect,
  onReasoningChange,
  onAddModel,
  onAddAttachment,
}: ButtonAreaProps) => {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { cliModels, cliModelsLoading, cliModelsError, cliDefaultModel, cliCatalogHasEntries, refreshCliModels } = useCliModels(currentProvider);

  const availableModels = useMemo(() => {
    return resolveProviderModels({
      provider: currentProvider,
      cliModels,
      cliCatalogHasEntries,
    });
  }, [currentProvider, cliModels, cliCatalogHasEntries]);

  // 所选模型的 opencode variants（推理力度档位）。
  const selectedModelInfo = availableModels.find(
    (m) => m.id === selectedModel
      || m.id.endsWith('/' + selectedModel)
      || selectedModel.endsWith('/' + m.id),
  );
  // 与 idea 一致的三态收敛：目录给了 `[]` 就尊重「这个模型没有档位」；
  // 只有目录完全没给（v1 未知）时才把已知无推理模型按空档位处理。
  const effectiveModelVariants = selectedModelInfo?.variants !== undefined
    ? selectedModelInfo.variants
    : (isKnownNonReasoningModel(selectedModel) ? [] : undefined);
  const availableReasoningLevels = getAvailableReasoningLevels(
    currentProvider,
    selectedModel,
    effectiveModelVariants,
  );

  // Ctrl+T 循环切换推理力度（对齐 opencode TUI `variant_cycle` 原生键位）。
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key !== 't' && e.key !== 'T') return;
      const levels = availableReasoningLevels;
      if (levels.length < 2) return;
      e.preventDefault();
      e.stopPropagation();
      const idx = levels.findIndex((level) => level.id === reasoningEffort);
      const next = levels[(idx + 1) % levels.length] ?? levels[0];
      onReasoningChange?.(next.id);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [availableReasoningLevels, reasoningEffort, onReasoningChange]);

  // When a dynamic model catalog arrives, ensure selection is a real entry.
  // The correction is DELAYED: on cold start the catalog can be transiently
  // incomplete (daemon prewarming, provider auth not warm yet) and an
  // immediate switch would clobber the user's persisted selection restored
  // from localStorage / backend tab state. If the model reappears (catalog
  // refresh) or the user picks another one within the window, we cancel.
  const AUTO_CORRECT_DELAY_MS = 4000;
  const latestCatalogRef = useRef({ models: availableModels, selectedModel, cliDefaultModel });
  latestCatalogRef.current = { models: availableModels, selectedModel, cliDefaultModel };
  useEffect(() => {
    const isDynamicProvider = currentProvider === 'opencode';
    if (!isDynamicProvider) return;
    // Only correct once a *real* catalog arrived. Static fallback lists
    // (OPENCODE_MODELS = just "opencode-default", CODEX built-ins, …) must not
    // clobber the user's choice — especially when ChatScreen remounts after
    // leaving history and briefly shows the fallback before the cache/fetch
    // lands.
    if (!cliCatalogHasEntries) return;
    if (cliModelsLoading) return;
    if (!availableModels.length || !onModelSelect) return;
    const exists = availableModels.some((model) => model.id === selectedModel);
    if (!exists) {
      const fallbackId = getFirstPreferredModelId(currentProvider, availableModels, cliDefaultModel)
        ?? (cliDefaultModel ?? availableModels[0].id);
      if (selectedModel === 'opencode-default' || !selectedModel) {
        onModelSelect(fallbackId);
        return;
      }
      const timer = window.setTimeout(() => {
        // Re-check against the *latest* state at fire time.
        const { models, selectedModel: currentSelection } = latestCatalogRef.current;
        const stillMissing = !models.some((model) => model.id === currentSelection);
        const stillSameSelection = currentSelection === selectedModel;
        if (stillMissing && stillSameSelection) {
          onModelSelect(fallbackId);
        }
      }, AUTO_CORRECT_DELAY_MS);
      return () => window.clearTimeout(timer);
    }
  }, [
    availableModels,
    currentProvider,
    onModelSelect,
    selectedModel,
    cliDefaultModel,
    cliCatalogHasEntries,
    cliModelsLoading,
  ]);

  /**
   * Handle submit button click
   */
  const handleSubmitClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onSubmit?.();
  }, [onSubmit]);

  /**
   * Handle stop button click
   */
  const handleStopClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onStop?.();
  }, [onStop]);

  /**
   * Handle mode selection
   */
  const handleModeSelect = useCallback((mode: PermissionMode) => {
    onModeSelect?.(mode);
  }, [onModeSelect]);

  /**
   * Handle model selection
   */
  const handleModelSelect = useCallback((modelId: string) => {
    onModelSelect?.(modelId);
  }, [onModelSelect]);

  /**
   * Handle reasoning depth selection
   */
  const handleReasoningChange = useCallback((effort: ReasoningEffort) => {
    onReasoningChange?.(effort);
  }, [onReasoningChange]);

  const handleAttachClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddAttachment?.(e.target.files);
    }
    e.target.value = '';
  }, [onAddAttachment]);

  // Collapse selector labels for every CLI when left cluster is about to hit the send cluster (10px).
  const buttonAreaRef = useRef<HTMLDivElement>(null);
  const buttonAreaLeftRef = useRef<HTMLDivElement>(null);
  const buttonAreaRightRef = useRef<HTMLDivElement>(null);
  const selectorContentKey = [
    currentProvider,
    selectedModel,
    permissionMode,
    reasoningEffort,
    cliModelsLoading ? 'loading' : 'ready',
  ].join('|');
  const selectorsCompact = useToolbarSelectorCompact(
    buttonAreaRef,
    buttonAreaLeftRef,
    buttonAreaRightRef,
    selectorContentKey,
  );

  return (
    <div
      ref={buttonAreaRef}
      className={`button-area${selectorsCompact ? ' button-area--compact' : ''}`}
      data-provider={currentProvider}
    >
      {/* Left side: selectors */}
      <div ref={buttonAreaLeftRef} className="button-area-left">
        <ModeSelect value={permissionMode} onChange={handleModeSelect} provider={currentProvider} />
        <ModelSelect
          value={selectedModel}
          onChange={handleModelSelect}
          models={availableModels}
          currentProvider={currentProvider}
          loading={cliModelsLoading}
          error={cliModelsError}
          onRetry={() => refreshCliModels(currentProvider)}
          onAddModel={onAddModel}
        />
        <ReasoningSelect
          value={reasoningEffort}
          onChange={handleReasoningChange}
          selectedModel={selectedModel}
          currentProvider={currentProvider}
          modelVariants={effectiveModelVariants}
        />
      </div>

      {/* Right side: attach + send/stop button */}
      <div ref={buttonAreaRightRef} className="button-area-right">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="attach-input"
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="attach-button"
          onClick={handleAttachClick}
          data-tooltip={t('chat.addAttachment', { defaultValue: 'Add attachment' })}
          aria-label={t('chat.addAttachment', { defaultValue: 'Add attachment' })}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
          </svg>
        </button>

        {/* Send/Stop button */}
        {isLoading ? (
          <button
            className="submit-button stop-button"
            onClick={handleStopClick}
            data-tooltip={t('chat.stopGeneration')}
            aria-label={t('chat.stopGeneration')}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="4" y="4" width="16" height="16" rx="3" />
            </svg>
          </button>
        ) : (
          <button
            className="submit-button"
            onClick={handleSubmitClick}
            disabled={disabled || !hasInputContent}
            data-tooltip={t('chat.sendMessageEnter')}
            aria-label={t('chat.sendMessageEnter')}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
};

export default ButtonArea;
