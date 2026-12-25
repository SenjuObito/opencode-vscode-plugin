import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  REASONING_LEVELS,
  getAvailableReasoningLevels,
  getRecommendedReasoningEffort,
  type ReasoningEffort,
} from '../types';
import { useDropdownPosition } from '../../../hooks/useDropdownPosition';
import { controlKeySymbol } from '../../../utils/platform';

function effortBarsLevel(effort: ReasoningEffort): number {
  const id = String(effort).toLowerCase();
  if (id === 'max' || id === 'xhigh') return 3;
  if (id === 'high') return 2;
  if (id === 'medium' || id === 'default') return 1;
  return 0;
}

function EffortSignalIcon({ level }: { level: ReasoningEffort }) {
  const idx = effortBarsLevel(level);
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#60a5fa"
      strokeWidth="2.3"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M5 18v-3" opacity="1" />
      <path d="M10 18v-6" opacity={idx >= 1 ? 1 : 0.24} />
      <path d="M15 18v-9" opacity={idx >= 2 ? 1 : 0.24} />
      <path d="M20 18V6" opacity={idx >= 3 ? 1 : 0.24} />
    </svg>
  );
}

const RELATIVE_INLINE_BLOCK_STYLE: React.CSSProperties = { position: 'relative', display: 'inline-block' };
const DROPDOWN_STYLE: React.CSSProperties = {
  position: 'absolute',
  bottom: '100%',
  marginBottom: '4px',
  zIndex: 10000,
  maxWidth: 'calc(100vw - 16px)',
  overflowX: 'hidden',
};
const LEVEL_INFO_STYLE: React.CSSProperties = { display: 'flex', flexDirection: 'column', flex: 1 };
const RECOMMENDED_TEXT_STYLE: React.CSSProperties = {
  marginLeft: '6px',
  fontSize: '11px',
  opacity: 0.65,
  fontWeight: 'normal',
};

/** 下拉顶部的快捷键提示行（非可点选项）。 */
const CYCLE_HINT_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  padding: '5px 10px',
  opacity: 0.65,
  cursor: 'default',
  borderBottom: '1px solid var(--dropdown-border, rgba(128,128,128,0.25))',
};

const KBD_BADGE_STYLE: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: '16px',
  padding: '0 3px',
  border: '1px solid var(--dropdown-border, rgba(128,128,128,0.4))',
  borderRadius: 3,
  fontSize: 10,
  lineHeight: '14px',
  fontFamily: 'inherit',
};

interface ReasoningSelectProps {
  value: ReasoningEffort;
  onChange: (effort: ReasoningEffort) => void;
  disabled?: boolean;
  selectedModel?: string;
  currentProvider?: string;
  /** 所选模型的 opencode variants（推理力度档位），来自动态模型目录。 */
  modelVariants?: string[];
}

/**
 * ReasoningSelect - Reasoning Effort Selector
 * Controls the depth of reasoning for AI models.
 */
export const ReasoningSelect = ({ value, onChange, disabled, selectedModel, currentProvider, modelVariants }: ReasoningSelectProps) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const { positionedStyle, recalculate } = useDropdownPosition({
    buttonRef,
    dropdownRef,
    preferredAlignment: 'right',
  });

  // Build the list of available levels for the current model.
  const availableLevels = getAvailableReasoningLevels(currentProvider, selectedModel, modelVariants);

  // Determine visibility:
  //   - If availableLevels is empty (model explicitly has no variants, e.g. mimo), hide the selector.
  //   - If availableLevels has entries, show the selector.
  const isVisible = availableLevels.length > 0;

  const recommendedEffort = useMemo(() => {
    return getRecommendedReasoningEffort(availableLevels.map(l => l.id));
  }, [availableLevels]);

  // When the model changes or effort is invalid, fall back to recommended effort
  const currentLevel = useMemo(
    () => availableLevels.find(l => l.id === value)
      ?? availableLevels.find(l => l.id === recommendedEffort)
      ?? availableLevels[0],
    [availableLevels, value, recommendedEffort],
  );

  useEffect(() => {
    if (!isVisible) {
      if (value !== 'default') {
        onChange('default');
      }
      return;
    }
    if (availableLevels.some(level => level.id === value)) {
      return;
    }
    if (currentLevel) {
      onChange(currentLevel.id);
    }
  }, [availableLevels, currentLevel, isVisible, onChange, value]);

  /**
   * Get translated text for reasoning level
   */
  const getReasoningText = (levelId: ReasoningEffort, field: 'label' | 'description') => {
    const key = `reasoning.${levelId}.${field}`;
    const fallback = REASONING_LEVELS.find(l => l.id === levelId)?.[field] || levelId;
    const text = t(key, { defaultValue: fallback });
    if (field === 'label' && text) {
      return text.charAt(0).toUpperCase() + text.slice(1);
    }
    return text;
  };

  /**
   * Toggle dropdown
   */
  const handleToggle = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      recalculate();
    }
  }, [isOpen, disabled, recalculate]);

  /**
   * Select reasoning level
   */
  const handleSelect = useCallback((effort: ReasoningEffort) => {
    onChange(effort);
    setIsOpen(false);
  }, [onChange]);

  /**
   * Close on outside click
   */
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 0);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    if (isOpen) {
      recalculate();
    }
  }, [isOpen, recalculate]);

  if (!isVisible || !currentLevel) return null;

  return (
    <div style={RELATIVE_INLINE_BLOCK_STYLE}>
      <button
        ref={buttonRef}
        className="selector-button"
        onClick={handleToggle}
        disabled={disabled}
        title={t('reasoning.title', { defaultValue: 'Select reasoning depth' })}
      >
        <span className="selector-icon-box">
          <EffortSignalIcon level={currentLevel.id} />
        </span>
        <span className="selector-button-text">{getReasoningText(currentLevel.id, 'label')}</span>
      </button>

      {isOpen && (
        <div
          ref={dropdownRef}
          className="selector-dropdown"
          style={{ ...DROPDOWN_STYLE, ...positionedStyle }}
        >
          {/* Ctrl+T 切换力度（对齐 opencode TUI variant_cycle 键位） */}
          <div
            className="selector-option reasoning-cycle-hint"
            data-testid="reasoning-cycle-hint"
            style={CYCLE_HINT_STYLE}
          >
            <span style={KBD_BADGE_STYLE}>{controlKeySymbol()}</span>
            <span style={KBD_BADGE_STYLE}>T</span>
            <span>{t('reasoning.cycleHint', { defaultValue: 'Cycle reasoning effort' })}</span>
          </div>

          {availableLevels.map((level) => (
            <div
              key={level.id}
              className={`selector-option ${level.id === currentLevel.id ? 'selected' : ''}`}
              onClick={() => handleSelect(level.id)}
              title={getReasoningText(level.id, 'description')}
            >
              <span className="selector-icon-box">
                <EffortSignalIcon level={level.id} />
              </span>
              <div style={LEVEL_INFO_STYLE}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <span>{getReasoningText(level.id, 'label')}</span>
                  {level.id === recommendedEffort && (
                    <span style={RECOMMENDED_TEXT_STYLE}>
                      ({t('reasoning.recommended', {
                        defaultValue: t('common.recommended', {
                          defaultValue: t('errorDiagnostic.recommended', { defaultValue: 'Recommended' }),
                        }),
                      })})
                    </span>
                  )}
                </div>
                <span className="mode-description">{getReasoningText(level.id, 'description')}</span>
              </div>
              {level.id === currentLevel.id && (
                <span className="codicon codicon-check check-mark" />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ReasoningSelect;
