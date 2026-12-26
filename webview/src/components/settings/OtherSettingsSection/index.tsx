import { CodiconSvg } from '../../CodiconSvg';
import { useState, useEffect, useCallback, Component, type ReactNode } from 'react';
import styles from './style.module.less';
import { useTranslation } from 'react-i18next';
import {
  loadHistoryWithImportance,
  deleteHistoryItem,
  clearAllHistory,
  addHistoryItem,
  updateHistoryItem,
  clearLowImportanceHistory,
  type HistoryItem,
} from '../../ChatInputBox/hooks/useInputHistory.js';
import { HistoryItemEditor } from './HistoryItemEditor.js';
import { SettingInfoIcon } from '../BasicConfigSection/SettingInfoIcon';

/**
 * Error boundary for OtherSettingsSection
 * Catches localStorage and other errors to prevent crash
 */
interface ErrorBoundaryState {
  hasError: boolean;
  error?: Error;
}

class OtherSettingsErrorBoundary extends Component<
  { children: ReactNode; fallbackMessage: string },
  ErrorBoundaryState
> {
  constructor(props: { children: ReactNode; fallbackMessage: string }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[OtherSettingsSection] Error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className={styles.errorFallback}>
          <CodiconSvg name="warning" className="codicon codicon-warning" />
          <span>{this.props.fallbackMessage}</span>
        </div>
      );
    }
    return this.props.children;
  }
}

interface OtherSettingsSectionProps {
  historyCompletionEnabled: boolean;
  onHistoryCompletionEnabledChange: (enabled: boolean) => void;
}

interface EditorState {
  isOpen: boolean;
  mode: 'add' | 'edit';
  item?: HistoryItem;
}

/**
 * Format timestamp to relative time string
 */
const formatRelativeTime = (timestamp: string | undefined, t: (key: string, options?: Record<string, unknown>) => string): string => {
  if (!timestamp) {
    return '';
  }
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) {
    return '';
  }
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  const units: [number, string][] = [
    [31536000, 'settings.other.historyCompletion.timeAgo.yearsAgo'],
    [2592000, 'settings.other.historyCompletion.timeAgo.monthsAgo'],
    [86400, 'settings.other.historyCompletion.timeAgo.daysAgo'],
    [3600, 'settings.other.historyCompletion.timeAgo.hoursAgo'],
    [60, 'settings.other.historyCompletion.timeAgo.minutesAgo'],
  ];

  for (const [unitSeconds, key] of units) {
    const interval = Math.floor(seconds / unitSeconds);
    if (interval >= 1) {
      return t(key, { count: interval });
    }
  }
  return t('settings.other.historyCompletion.timeAgo.justNow');
};

const OtherSettingsSection = ({
  historyCompletionEnabled,
  onHistoryCompletionEnabledChange,
}: OtherSettingsSectionProps) => {
  const { t } = useTranslation();
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [editorState, setEditorState] = useState<EditorState>({
    isOpen: false,
    mode: 'add',
  });

  // Reload history items
  const reloadHistory = useCallback(() => {
    try {
      setHistoryItems(loadHistoryWithImportance());
    } catch (e) {
      console.error('[OtherSettingsSection] Failed to load history:', e);
      setHistoryItems([]);
    }
  }, []);

  // Load history items immediately on mount
  useEffect(() => {
    reloadHistory();
  }, [reloadHistory]);

  const handleDeleteItem = useCallback((item: HistoryItem) => {
    try {
      deleteHistoryItem(item.text);
      setHistoryItems((prev) => prev.filter((i) => i.text !== item.text));
    } catch (e) {
      console.error('[OtherSettingsSection] Failed to delete history item:', e);
    }
  }, []);

  const handleClearAll = useCallback(() => {
    try {
      clearAllHistory();
      setHistoryItems([]);
    } catch (e) {
      console.error('[OtherSettingsSection] Failed to clear history:', e);
    }
  }, []);

  const handleClearLowImportance = useCallback(() => {
    try {
      const deleted = clearLowImportanceHistory(1);
      if (deleted > 0) {
        reloadHistory();
      }
    } catch (e) {
      console.error('[OtherSettingsSection] Failed to clear low importance history:', e);
    }
  }, [reloadHistory]);

  const handleOpenAddEditor = useCallback(() => {
    setEditorState({
      isOpen: true,
      mode: 'add',
    });
  }, []);

  const handleOpenEditEditor = useCallback((item: HistoryItem) => {
    setEditorState({
      isOpen: true,
      mode: 'edit',
      item,
    });
  }, []);

  const handleCloseEditor = useCallback(() => {
    setEditorState((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const handleSaveEditor = useCallback(
    (text: string, importance: number) => {
      try {
        if (editorState.mode === 'add') {
          addHistoryItem(text, importance);
        } else if (editorState.item) {
          updateHistoryItem(editorState.item.text, text, importance);
        }
        reloadHistory();
      } catch (e) {
        console.error('[OtherSettingsSection] Failed to save history item:', e);
      }
    },
    [editorState.mode, editorState.item, reloadHistory]
  );

  // Count items with low importance for display
  const lowImportanceCount = historyItems.filter((item) => item.importance <= 1).length;

  return (
    <div className={styles.configSection}>
      {/* Single unified card (matching BasicConfigSection style) */}
      <div className={styles.v2GroupCard}>
        {/* Row 1: History input completion toggle */}
        <div className={styles.v2SettingRow}>
          <div className={styles.v2LabelWithInfo}>
            <span className={styles.settingRowLabel}>
              {t('settings.other.historyCompletion.label')}
            </span>
            <SettingInfoIcon text={t('settings.other.historyCompletion.hint')} />
          </div>
          <label className={styles.toggleWrapper}>
            <input
              type="checkbox"
              className={styles.toggleInput}
              checked={historyCompletionEnabled}
              onChange={(e) => onHistoryCompletionEnabledChange(e.target.checked)}
            />
            <span className={styles.toggleSlider} />
          </label>
        </div>

        {/* Row 2: History records header & actions */}
        <div className={styles.v2HeaderRow}>
          <div className={styles.v2LabelWithInfo}>
            <span className={styles.settingRowLabel}>
              {t('settings.other.historyCompletion.manageHistory')}
            </span>
            <span className={styles.v2CountText}>{historyItems.length}</span>
            <SettingInfoIcon text={t('settings.other.historyCompletion.clearLowHint')} />
          </div>

          <div className={styles.v2ToolbarActions}>
            <button
              type="button"
              className={`${styles.v2PillBtn} ${styles.v2AmberPill}`}
              onClick={handleClearLowImportance}
              disabled={lowImportanceCount === 0}
              data-tooltip={t('settings.other.historyCompletion.clearLowHint')}
            >
              <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
              </svg>
              <span>
                {t('settings.other.historyCompletion.clearLow')}
                {lowImportanceCount > 0 ? ` (${lowImportanceCount})` : ''}
              </span>
            </button>
            {historyItems.length > 0 && (
              <button
                type="button"
                className={`${styles.v2PillBtn} ${styles.v2DangerPill}`}
                onClick={handleClearAll}
                data-tooltip={t('settings.other.historyCompletion.clearAll')}
              >
                <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
                <span>{t('settings.other.historyCompletion.clearAll')}</span>
              </button>
            )}
            <button
              type="button"
              className={styles.v2PrimaryBtn}
              onClick={handleOpenAddEditor}
            >
              <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>{t('settings.other.historyCompletion.add')}</span>
            </button>
          </div>
        </div>

        {/* History list rows inside the same card */}
        {historyItems.length === 0 ? (
          <div className={styles.v2Empty}>
            <span>{t('settings.other.historyCompletion.empty')}</span>
          </div>
        ) : (
          <ul className={styles.v2List}>
            {historyItems.map((item, index) => {
              const impClass = item.importance >= 3
                ? styles.v2ImpHigh
                : item.importance === 2
                  ? styles.v2ImpMid
                  : styles.v2ImpLow;
              return (
                <li
                  key={`${item.text}-${index}`}
                  className={styles.v2Row}
                >
                  <span
                    className={`${styles.v2ImpBadge} ${impClass}`}
                    data-tooltip={`${t('settings.other.historyCompletion.importance')} ${item.importance}`}
                  >
                    {item.importance}
                  </span>
                  <span className={styles.v2RowText} data-tooltip={item.text}>
                    {item.text}
                  </span>
                  {item.timestamp && (
                    <span
                      className={styles.v2RowTime}
                      data-tooltip={new Date(item.timestamp).toLocaleString()}
                    >
                      {formatRelativeTime(item.timestamp, t)}
                    </span>
                  )}
                  <div className={styles.v2RowActions}>
                    <button
                      type="button"
                      className={styles.v2IconBtn}
                      onClick={() => handleOpenEditEditor(item)}
                      data-tooltip={t('settings.other.historyCompletion.edit')}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className={`${styles.v2IconBtn} ${styles.v2DangerIconBtn}`}
                      onClick={() => handleDeleteItem(item)}
                      data-tooltip={t('settings.other.historyCompletion.delete')}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      </svg>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Editor Dialog */}
      <HistoryItemEditor
        isOpen={editorState.isOpen}
        onClose={handleCloseEditor}
        onSave={handleSaveEditor}
        mode={editorState.mode}
        initialText={editorState.item?.text}
        initialImportance={editorState.item?.importance}
      />
    </div>
  );
};

/**
 * Wrapped component with error boundary
 */
const OtherSettingsSectionWithErrorBoundary = (props: OtherSettingsSectionProps) => {
  const { t } = useTranslation();
  return (
    <OtherSettingsErrorBoundary fallbackMessage={t('settings.other.loadError', 'Failed to load settings')}>
      <OtherSettingsSection {...props} />
    </OtherSettingsErrorBoundary>
  );
};

export default OtherSettingsSectionWithErrorBoundary;
export { OtherSettingsSection, OtherSettingsErrorBoundary };
