import { useTranslation } from 'react-i18next';
import { CodiconSvg } from '../CodiconSvg';
import type { QueuedMessage, TabQueueErrorView } from '../../store/tabQueueStore';

export interface MessageQueueProps {
  /** Items waiting for their turn. */
  queue: QueuedMessage[];
  /** True after the user stopped a turn: the queue waits for a resume. */
  paused?: boolean;
  /** Last send failure reported by the host. */
  error?: TabQueueErrorView | null;
  /** Remove a pending item. */
  onRemove: (id: string) => void;
  /** User confirmed: continue consuming the queue. */
  onResume?: () => void;
}

function preview(item: QueuedMessage): string {
  const text = item.content.trim();
  if (text) return text;
  const count = item.attachments?.length ?? 0;
  return count > 0 ? `${count} attachment${count > 1 ? 's' : ''}` : '';
}

/**
 * MessageQueue — the active tab's outbox.
 *
 * <p>This is a projection, not a scheduling surface: the host owns the queue
 * and decides when an item is sent. Only items that are *still waiting* are
 * listed — the moment the host starts sending one it leaves this list and
 * appears in the conversation instead. A halted banner with an explicit
 * "continue" stays: after a stop the host waits for that confirmation instead
 * of sending the next prompt automatically. A send failure halts the pump the
 * same way (`lastError`), so the same button must be reachable there too —
 * without it the failed item sits at the head and every new message queues
 * behind it forever.</p>
 */
export function MessageQueue({
  queue,
  paused = false,
  error,
  onRemove,
  onResume,
}: MessageQueueProps) {
  const { t } = useTranslation();
  if (queue.length === 0 && !error) {
    return null;
  }

  return (
    <div className="message-queue">
      {error && (
        <div className="message-queue-banner message-queue-banner-error" role="alert">
          <CodiconSvg name="warning" className="codicon codicon-warning" />
          <span className="message-queue-banner-text" data-tooltip={error.message}>{error.message}</span>
          {onResume && (
            <button className="message-queue-resume" onClick={onResume}>
              {t('chat.resumeQueue')}
            </button>
          )}
        </div>
      )}
      {paused && (
        <div className="message-queue-banner message-queue-banner-paused">
          <CodiconSvg name="debug-pause" className="codicon codicon-debug-pause" />
          <span className="message-queue-banner-text">{t('chat.queuePaused')}</span>
          {onResume && (
            <button className="message-queue-resume" onClick={onResume}>
              {t('chat.resumeQueue')}
            </button>
          )}
        </div>
      )}
      {/* Render in reverse order so newest is at bottom (closest to input) */}
      {[...queue].reverse().map((item, reversedIndex) => {
        // Calculate actual queue position (1-based, from bottom)
        const queuePosition = queue.length - reversedIndex;
        return (
          <div key={item.id} className="message-queue-item">
            <span className="message-queue-number">{queuePosition}</span>
            <span className="message-queue-content" data-tooltip={item.content}>
              {preview(item)}
            </span>
            {(item.attachments?.length ?? 0) > 0 && (
              <span className="message-queue-badge" data-tooltip={`${item.attachments?.length} attachment(s)`}>
                {item.attachments?.length}
              </span>
            )}
            <button
              className="message-queue-remove"
              onClick={() => onRemove(item.id)}
              data-tooltip="Remove from queue"
            >
              <CodiconSvg name="close" className="codicon codicon-close" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default MessageQueue;
