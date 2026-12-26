import { CodiconSvg } from '../CodiconSvg';
import type { TFunction } from 'i18next';
import type { Attachment, QueuedMessage, TabQueueErrorView } from './types.js';
import type { ClaudeMessage } from '../../types';
import { AttachmentList } from './AttachmentList.js';
import { ContextBar } from './ContextBar.js';
import { MessageQueue } from './MessageQueue.js';
import { StatusNoticeBar } from '../StatusNoticeBar';
import { GITHUB_REPO_WEB_URL } from '../../version/githubReleases';
import { openBrowser } from '../../utils/bridge';
export function ChatInputBoxHeader({
  daemonStatusLoaded,
  daemonAlive,
  onRetryDaemonStatus,
  t,
  messages,
  getMessageText,
  attachments,
  onRemoveAttachment,
  activeFile,
  selectedLines,
  usagePercentage,
  usageUsedTokens,
  usageMaxTokens,
  showUsage,
  onClearContext,
  onAddAttachment,
  statusPanelExpanded,
  onToggleStatusPanel,
  messageQueue,
  queuePaused,
  queueError,
  onRemoveFromQueue,
  onResumeQueue,
  autoOpenFileEnabled,
  onRequestEnableFileContext,
  onCompactClick,
  historyLoading,
  showOpenSourceBanner,
  onDismissOpenSourceBanner,
}: {
  daemonStatusLoaded: boolean;
  daemonAlive: boolean;
  onRetryDaemonStatus?: () => void;
  t: TFunction;
  messages?: ClaudeMessage[];
  getMessageText?: (message: ClaudeMessage) => string;
  attachments: Attachment[];
  onRemoveAttachment: (id: string) => void;
  activeFile?: string;
  selectedLines?: string;
  usagePercentage: number;
  usageUsedTokens?: number;
  usageMaxTokens?: number;
  showUsage: boolean;
  onClearContext?: () => void;
  onAddAttachment: (files: FileList) => void;
  statusPanelExpanded: boolean;
  onToggleStatusPanel?: () => void;
  messageQueue?: QueuedMessage[];
  queuePaused?: boolean;
  queueError?: TabQueueErrorView | null;
  onRemoveFromQueue?: (id: string) => void;
  onResumeQueue?: () => void;
  autoOpenFileEnabled?: boolean;
  onRequestEnableFileContext?: () => void;
  onCompactClick?: () => void;
  historyLoading?: boolean;
  showOpenSourceBanner?: boolean;
  onDismissOpenSourceBanner?: () => void;
}) {
  return (
    <>
      {/* Open source promo banner */}
      {showOpenSourceBanner && (
        <div className="open-source-banner">
          <span className="banner-text">{t('chat.openSourceBanner')}</span>
          <button
            type="button"
            className="banner-star"
            aria-label={t('chat.openSourceBannerStarAria')}
            onClick={(e) => {
              e.stopPropagation();
              openBrowser(GITHUB_REPO_WEB_URL);
            }}
          >
            <svg className="star-icon" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
              <path d="M12 2.5l2.9 5.88 6.49.94-4.7 4.58 1.11 6.46L12 17.9l-5.8 3.05 1.11-6.46-4.7-4.58 6.49-.94z" />
            </svg>
            <span className="banner-star-text">{t('chat.openSourceBannerStar')}</span>
          </button>
          <button
            type="button"
            className="banner-close"
            aria-label={t('common.close')}
            onClick={(e) => {
              e.stopPropagation();
              onDismissOpenSourceBanner?.();
            }}
          >
            &#x2715;
          </button>
        </div>
      )}

      {/* Status notice bar for retry or quota exhaustion banner */}
      <StatusNoticeBar messages={messages} getMessageText={getMessageText} />

      {/* Daemon status warning bar */}
      {(!daemonStatusLoaded || !daemonAlive) && (
        <div className={`sdk-warning-bar ${!daemonStatusLoaded ? 'sdk-loading' : ''}`}>
          <span
            className={`codicon ${!daemonStatusLoaded ? 'codicon-loading codicon-modifier-spin' : 'codicon-warning'}`}
          />
          <span className="sdk-warning-text">
            {!daemonStatusLoaded
              ? t('chat.daemonStatusLoading')
              : t('chat.daemonNotRunning')}
          </span>
          {daemonStatusLoaded && !daemonAlive && onRetryDaemonStatus && (
            <button
              className="sdk-install-btn"
              onClick={(e) => {
                e.stopPropagation();
                onRetryDaemonStatus();
              }}
            >
              <CodiconSvg name="refresh" className="codicon codicon-refresh" />
              <span>{t('chat.retryDaemonStatus')}</span>
            </button>
          )}
        </div>
      )}

      {/* Session loading bar */}
      {historyLoading && (
        <div className="session-loading-bar">
          <CodiconSvg name="loading" spin className="codicon codicon-loading" />
          <span className="session-loading-text">{t('statusPanel.loadingSession')}</span>
        </div>
      )}

      {/* Message queue (waiting items + paused/error state) */}
      {(messageQueue?.length ?? 0) > 0 || queueError ? (
        <MessageQueue
          queue={messageQueue ?? []}
          paused={queuePaused ?? false}
          error={queueError ?? null}
          onRemove={onRemoveFromQueue ?? (() => {})}
          onResume={onResumeQueue}
        />
      ) : null}

      {/* Attachment list */}
      {attachments.length > 0 && (
        <AttachmentList attachments={attachments} onRemove={onRemoveAttachment} />
      )}

      {/* Context bar (Top Control Bar) */}
      <ContextBar
        activeFile={activeFile}
        selectedLines={selectedLines}
        percentage={usagePercentage}
        usedTokens={usageUsedTokens}
        maxTokens={usageMaxTokens}
        showUsage={showUsage}
        onClearFile={onClearContext}
        onAddAttachment={onAddAttachment}
        statusPanelExpanded={statusPanelExpanded}
        onToggleStatusPanel={onToggleStatusPanel}
        autoOpenFileEnabled={autoOpenFileEnabled}
        onRequestEnableFileContext={onRequestEnableFileContext}
        onCompactClick={onCompactClick}
      />
    </>
  );
}
