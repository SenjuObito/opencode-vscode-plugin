import React, { useRef, useState, useEffect, useCallback, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { getFileIcon } from '../../utils/fileIcons';
import { TokenIndicator } from './TokenIndicator';

const CURSOR_DEFAULT_STYLE: React.CSSProperties = { cursor: 'default' };
const FILE_ICON_STYLE: React.CSSProperties = {
  marginRight: 4,
  display: 'inline-flex',
  alignItems: 'center',
  width: 16,
  height: 16,
};

interface ContextBarProps {
  activeFile?: string;
  selectedLines?: string;
  percentage?: number;
  usedTokens?: number;
  maxTokens?: number;
  showUsage?: boolean;
  onClearFile?: () => void;
  onAddAttachment?: (files: FileList) => void;
  /** Current provider (for conditional rendering) */
  /** Whether there are messages (for rewind button visibility) */
  /** Rewind callback */
  /** Whether StatusPanel is expanded */
  statusPanelExpanded?: boolean;
  /** Toggle StatusPanel expand/collapse */
  onToggleStatusPanel?: () => void;
  /** Whether auto open file is enabled */
  autoOpenFileEnabled?: boolean;
  /** Callback to enable file context (called from placeholder click) */
  onRequestEnableFileContext?: () => void;
  /** Callback to trigger compact command */
  onCompactClick?: () => void;
}

export const ContextBar: React.FC<ContextBarProps> = memo(({
  activeFile,
  selectedLines,
  percentage = 0,
  usedTokens,
  maxTokens,
  showUsage = true,
  onClearFile,
  onAddAttachment: _onAddAttachment,
  statusPanelExpanded: _statusPanelExpanded = true,
  onToggleStatusPanel: _onToggleStatusPanel,
  autoOpenFileEnabled = false,
  onRequestEnableFileContext,
  onCompactClick,
}) => {
  const { t } = useTranslation();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [showEnablePopover, setShowEnablePopover] = useState(false);

  // Reset popover state when autoOpenFileEnabled changes
  useEffect(() => {
    if (autoOpenFileEnabled) {
      setShowEnablePopover(false);
    }
  }, [autoOpenFileEnabled]);

  // Click outside or Escape to close popover
  useEffect(() => {
    if (!showEnablePopover) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowEnablePopover(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowEnablePopover(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showEnablePopover]);

  const handlePlaceholderClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setShowEnablePopover(true);
  }, []);

  const handlePopoverCancel = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setShowEnablePopover(false);
  }, []);

  const handlePopoverConfirm = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setShowEnablePopover(false);
    onRequestEnableFileContext?.();
  }, [onRequestEnableFileContext]);

  // Extract filename from path
  const getFileName = (path: string) => {
    return path.split(/[/\\]/).pop() || path;
  };

  const getFileIconSvg = (path: string) => {
    const fileName = getFileName(path);
    const extension = fileName.indexOf('.') !== -1 ? fileName.split('.').pop() : '';
    return getFileIcon(extension, fileName);
  };

  const displayText = activeFile ? (
    selectedLines ? `${getFileName(activeFile)}#${selectedLines}` : getFileName(activeFile)
  ) : '';

  const fullDisplayText = activeFile ? (
    selectedLines ? `${activeFile}#${selectedLines}` : activeFile
  ) : '';

  return (
    <div className="context-bar context-bar--minimal">
      {/* Left: Active Context Chip or Empty Placeholder */}
      {displayText ? (
        <div
          className="context-item has-tooltip"
          data-tooltip={fullDisplayText}
          style={CURSOR_DEFAULT_STYLE}
        >
          {activeFile && (
            <span
              className="context-file-icon"
              style={FILE_ICON_STYLE}
              dangerouslySetInnerHTML={{ __html: getFileIconSvg(activeFile) }}
            />
          )}
          <span className="context-text">
            <span dir="ltr">{displayText}</span>
          </span>
          <span
            className="context-close"
            onClick={onClearFile}
            data-tooltip="Remove file context"
            aria-label="Remove file context"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </span>
        </div>
      ) : !autoOpenFileEnabled && (
        <div className="context-file-placeholder-wrapper" ref={popoverRef}>
          <button
            className="context-file-placeholder"
            onClick={handlePlaceholderClick}
            data-tooltip={t('fileContext.placeholder')}
            aria-label={t('fileContext.placeholder')}
            type="button"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            <span className="placeholder-text">{t('fileContext.placeholder')}</span>
          </button>

          {showEnablePopover && (
            <div className="file-context-confirm-popover">
              <div className="popover-title">{t('fileContext.enableTitle')}</div>
              <div className="popover-description">{t('fileContext.enableDescription')}</div>
              <div className="popover-actions">
                <button
                  className="popover-btn popover-btn-cancel"
                  onClick={handlePopoverCancel}
                >
                  {t('fileContext.cancel')}
                </button>
                <button
                  className="popover-btn popover-btn-confirm"
                  onClick={handlePopoverConfirm}
                >
                  {t('fileContext.enable')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Right side: Token Indicator only (attach button lives in bottom-right toolbar) */}
      <div className="context-tools-right">
        {showUsage && (
          <div
            className="context-token-indicator"
            onClick={onCompactClick}
            style={{ cursor: 'pointer' }}
            data-tooltip={t('chat.compactTooltip')}
            aria-label={t('chat.compactTooltip')}
          >
            <TokenIndicator
              percentage={percentage}
              usedTokens={usedTokens}
              maxTokens={maxTokens}
              size={14}
            />
          </div>
        )}
      </div>
    </div>
  );
});
