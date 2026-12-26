import { memo, useCallback } from 'react';
import type { TFunction } from 'i18next';
import type { HistorySessionSummary } from '../../types';
import { extractCommandMessageContent } from '../../utils/messageUtils';
import { sanitizeUserText } from '../../utils/sanitizeUserText';

// Module-level style constants (avoid breaking memoization)
const HIGHLIGHT_MARK_STYLE: React.CSSProperties = {
  backgroundColor: '#ffd700',
  color: '#000',
  padding: '0 2px',
};

export const formatTimeAgo = (timestamp: string | undefined, t: (key: string) => string) => {
  if (!timestamp) {
    return '';
  }
  const seconds = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
  const units: [number, string][] = [
    [31536000, t('history.timeAgo.yearsAgo')],
    [2592000, t('history.timeAgo.monthsAgo')],
    [86400, t('history.timeAgo.daysAgo')],
    [3600, t('history.timeAgo.hoursAgo')],
    [60, t('history.timeAgo.minutesAgo')],
  ];

  for (const [unitSeconds, label] of units) {
    const interval = Math.floor(seconds / unitSeconds);
    if (interval >= 1) {
      return `${interval} ${label}`;
    }
  }
  return `${Math.max(seconds, 1)} ${t('history.timeAgo.secondsAgo')}`;
};

export const formatFileSize = (bytes: number | undefined): { text: string; isMB: boolean } => {
  if (!bytes || bytes === 0) {
    return { text: '0 KB', isMB: false };
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return { text: `${kb.toFixed(1)} KB`, isMB: false };
  }
  const mb = kb / 1024;
  return { text: `${mb.toFixed(1)} MB`, isMB: true };
};

// Highlight matching text within a label
export const highlightText = (text: string, query: string) => {
  if (!query.trim()) {
    return <span>{text}</span>;
  }

  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const index = lowerText.indexOf(lowerQuery);

  if (index === -1) {
    return <span>{text}</span>;
  }

  const before = text.slice(0, index);
  const match = text.slice(index, index + query.length);
  const after = text.slice(index + query.length);

  return (
    <span>
      {before}
      <mark style={HIGHLIGHT_MARK_STYLE}>{match}</mark>
      {after}
    </span>
  );
};

export const stopPropagationHandler = (e: React.MouseEvent) => {
  e.stopPropagation();
};

// Entrypoints the backend conversion service actually knows how to rewrite
// (SessionConversionService only matches sdk-cli / claude-vscode patterns).

export interface HistoryListItemProps {
  session: HistorySessionSummary;
  isEditing: boolean;
  isSelected: boolean;
  isSelectionMode: boolean;
  isCopied: boolean;
  isCopyFailed: boolean;
  editingTitle: string;
  searchQuery: string;
  t: TFunction;
  onItemClick: (session: HistorySessionSummary, isEditing: boolean) => void;
  onSelectionToggle: (sessionId: string) => void;
  onEditStart: (sessionId: string, currentTitle: string) => void;
  onEditSave: (sessionId: string, title: string) => void;
  onEditCancel: () => void;
  onEditTitleChange: (value: string) => void;
  onExport: (sessionId: string, title: string) => void;
  onDelete: (sessionId: string) => void;
  onFavorite: (sessionId: string) => void;
  onCopySessionId: (sessionId: string) => void;
}

export const HistoryListItem = memo(({
  session,
  isEditing,
  isSelected,
  isSelectionMode,
  isCopied,
  isCopyFailed,
  editingTitle,
  searchQuery,
  t,
  onItemClick,
  onSelectionToggle,
  onEditStart,
  onEditSave,
  onEditCancel,
  onEditTitleChange,
  onExport,
  onDelete,
  onFavorite,
  onCopySessionId,
}: HistoryListItemProps) => {
  const handleRowClick = useCallback(() => {
    onItemClick(session, isEditing);
  }, [onItemClick, session, isEditing]);

  const handleCheckboxChange = useCallback(() => {
    onSelectionToggle(session.sessionId);
  }, [onSelectionToggle, session.sessionId]);

  const handleEditStart = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onEditStart(session.sessionId, session.title);
  }, [onEditStart, session.sessionId, session.title]);

  const handleEditSave = useCallback((e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    onEditSave(session.sessionId, editingTitle);
  }, [onEditSave, session.sessionId, editingTitle]);

  const handleEditCancel = useCallback((e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    onEditCancel();
  }, [onEditCancel]);

  const handleEditChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    onEditTitleChange(e.target.value);
  }, [onEditTitleChange]);

  const handleEditKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleEditSave(e);
    } else if (e.key === 'Escape') {
      handleEditCancel(e);
    }
  }, [handleEditSave, handleEditCancel]);

  const handleExport = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onExport(session.sessionId, session.title);
  }, [onExport, session.sessionId, session.title]);

  const handleDelete = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onDelete(session.sessionId);
  }, [onDelete, session.sessionId]);

  const handleFavorite = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onFavorite(session.sessionId);
  }, [onFavorite, session.sessionId]);

  const handleCopy = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onCopySessionId(session.sessionId);
  }, [onCopySessionId, session.sessionId]);

  const showEntrypointBadge = session.entrypoint && session.entrypoint !== 'cli' && session.entrypoint !== 'remote';
  const showExportButton = true;
  const timeLabel = formatTimeAgo(session.lastTimestamp, t);

  return (
    <div
      className={`history-item ${isSelectionMode ? 'selection-mode' : ''} ${isSelected ? 'selected' : ''}`}
      onClick={handleRowClick}
    >
      {isSelectionMode && (
        <label
          className="history-selection-checkbox-wrapper"
          onClick={stopPropagationHandler}
          data-tooltip={t('history.selectSession')}
        >
          <input
            type="checkbox"
            className="history-selection-checkbox"
            checked={isSelected}
            onChange={handleCheckboxChange}
            onClick={stopPropagationHandler}
            aria-label={t('history.selectSessionWithTitle', { title: extractCommandMessageContent(sanitizeUserText(session.title)) })}
          />
        </label>
      )}

      <div className="history-item-content">
        <div className="history-item-header">
          <div className="history-item-title">
            {isEditing ? (
              <div className="history-title-edit-mode" onClick={stopPropagationHandler}>
                <input
                  type="text"
                  className="history-title-input"
                  value={editingTitle}
                  onChange={handleEditChange}
                  maxLength={50}
                  autoFocus
                  onKeyDown={handleEditKeyDown}
                />
                <button
                  className="history-title-save-btn"
                  onClick={handleEditSave}
                  data-tooltip={t('history.saveTitleButton')}
                >
                  <span className="codicon codicon-check"></span>
                </button>
                <button
                  className="history-title-cancel-btn"
                  onClick={handleEditCancel}
                  data-tooltip={t('history.cancelEditButton')}
                >
                  <span className="codicon codicon-close"></span>
                </button>
              </div>
            ) : (
              highlightText(extractCommandMessageContent(sanitizeUserText(session.title)), searchQuery)
            )}
          </div>
        </div>

        <div className="history-item-meta">
          {showEntrypointBadge && (
            <>
              <span
                className={`history-entrypoint-badge history-entrypoint-${session.entrypoint}`}
                data-tooltip={t(`history.entrypointTooltip.${session.entrypoint}`, { defaultValue: session.entrypoint })}
              >
                <span className={`codicon ${
                  session.entrypoint === 'sdk-cli' ? 'codicon-symbol-namespace' :
                  session.entrypoint === 'claude-vscode' ? 'codicon-extensions' :
                  session.entrypoint === 'sdk' ? 'codicon-symbol-method' :
                  'codicon-debug-alt'
                }`}></span>
                {t(`history.entrypointLabel.${session.entrypoint}`, { defaultValue: session.entrypoint })}
              </span>
              <span className="history-meta-dot" aria-hidden="true" />
            </>
          )}
          {typeof session.messageCount === 'number' && session.messageCount > 0 && (
            <>
              <span>{t('history.messageCount', { count: session.messageCount, defaultValue: `${session.messageCount} 条` })}</span>
              <span className="history-meta-dot" aria-hidden="true" />
            </>
          )}
          <span className="history-session-id" data-tooltip={session.sessionId}>
            {session.sessionId.slice(0, 8)}
          </span>
          {timeLabel && (
            <>
              <span className="history-meta-dot" aria-hidden="true" />
              <span className="history-item-time">{timeLabel}</span>
            </>
          )}
          {session.model && (
            <span className="history-model-chip" data-tooltip={session.model}>
              {session.model}
            </span>
          )}
        </div>
      </div>

      {!isEditing && !isSelectionMode && (
        <div className={`history-action-buttons ${session.isFavorited ? 'has-favorite' : ''}`}>
          <button
            className={`history-favorite-btn ${session.isFavorited ? 'favorited' : ''}`}
            onClick={handleFavorite}
            data-tooltip={session.isFavorited ? t('history.unfavoriteSession') : t('history.favoriteSession')}
            aria-label={session.isFavorited ? t('history.unfavoriteSession') : t('history.favoriteSession')}
          >
            <span className={session.isFavorited ? 'codicon codicon-star-full' : 'codicon codicon-star-empty'}></span>
          </button>
          <button
            className="history-edit-btn"
            onClick={handleEditStart}
            data-tooltip={t('history.editTitle')}
            aria-label={t('history.editTitle')}
          >
            <span className="codicon codicon-edit"></span>
          </button>
          <button
            className={`history-copy-id-btn ${isCopied ? 'copied' : ''} ${isCopyFailed ? 'failed' : ''}`}
            onClick={handleCopy}
            data-tooltip={isCopied ? t('history.sessionIdCopied') : isCopyFailed ? t('history.copyFailed') : t('history.copySessionId')}
            aria-label={t('history.copySessionId')}
          >
            <span className={`codicon ${isCopied ? 'codicon-check' : isCopyFailed ? 'codicon-error' : 'codicon-copy'}`}></span>
          </button>
          {showExportButton && (
            <button
              className="history-export-btn"
              onClick={handleExport}
              data-tooltip={t('history.exportSession')}
              aria-label={t('history.exportSession')}
            >
              <span className="codicon codicon-arrow-down"></span>
            </button>
          )}
          <button
            className="history-delete-btn"
            onClick={handleDelete}
            data-tooltip={t('history.deleteSession')}
            aria-label={t('history.deleteSession')}
          >
            <span className="codicon codicon-trash"></span>
          </button>
        </div>
      )}
    </div>
  );
});

HistoryListItem.displayName = 'HistoryListItem';
