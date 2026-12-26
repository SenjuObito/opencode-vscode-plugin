import { useTranslation } from 'react-i18next';

const FOOTER_ACTIONS_STYLE: React.CSSProperties = { marginLeft: 'auto' };

interface McpConfirmDialogProps {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * MCP Confirm Dialog
 */
export function McpConfirmDialog({
  title,
  message,
  confirmText,
  cancelText,
  onConfirm,
  onCancel,
}: McpConfirmDialogProps) {
  const { t } = useTranslation();
  const resolvedConfirmText = confirmText ?? t('common.confirm');
  const resolvedCancelText = cancelText ?? t('common.cancel');
  // Close on overlay click
  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      onCancel();
    }
  };

  return (
    <div className="dialog-overlay" onClick={handleOverlayClick}>
      <div className="dialog mcp-confirm-dialog">
        <div className="dialog-header">
          <h3>{title}</h3>
          <button className="close-btn" onClick={onCancel}>
            <span className="codicon codicon-close"></span>
          </button>
        </div>

        <div className="dialog-body">
          <div className="confirm-content">
            <span className="codicon codicon-warning confirm-icon"></span>
            <p className="confirm-message">{message}</p>
          </div>
        </div>

        <div className="dialog-footer">
          <div className="footer-actions" style={FOOTER_ACTIONS_STYLE}>
            <button className="btn btn-secondary" onClick={onCancel}>
              {resolvedCancelText}
            </button>
            <button className="btn btn-danger" onClick={onConfirm}>
              {resolvedConfirmText}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
