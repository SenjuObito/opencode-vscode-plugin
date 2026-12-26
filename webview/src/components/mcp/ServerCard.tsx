/**
 * Server Card Component
 * Clean grouped-list row; click to expand lightweight ghost actions.
 */

import type { McpServer, McpServerStatusInfo } from '../../types/mcp';
import type { ServerRefreshState, ServerToolsState, McpTool } from './types';
import { getServerStatusInfo, getStatusText, isServerEnabled } from './utils';
import { isEmptyToolsResult } from './ServerToolsPanel';

export interface ServerCardProps {
  server: McpServer;
  isFirst?: boolean;
  isExpanded: boolean;
  serverStatus: Map<string, McpServerStatusInfo>;
  refreshState?: ServerRefreshState[string];
  toolsInfo?: ServerToolsState[string];
  pendingKind?: 'added' | 'modified' | 'deleted';
  t: (key: string, options?: Record<string, unknown>) => string;
  onToggleExpand: () => void;
  onToggleServer: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onRefresh: () => void;
  onLoadTools: (forceRefresh: boolean) => void;
  onCopyUrl: (url: string) => void;
  onToolHover: (tool: McpTool | null, position?: { x: number; y: number }) => void;
}

export function ServerCard({
  server,
  isFirst = false,
  isExpanded,
  serverStatus,
  toolsInfo,
  pendingKind,
  t,
  onToggleExpand,
  onToggleServer,
  onEdit,
  onDelete,
  onCopy,
  onRefresh,
}: ServerCardProps) {
  const statusInfo = getServerStatusInfo(server, serverStatus);
  const status = statusInfo?.status;
  const effectiveStatus: McpServerStatusInfo['status'] | undefined =
    status === 'pending' && (toolsInfo?.tools?.length ?? 0) > 0
      ? 'connected'
      : status;
  const enabled = isServerEnabled(server);
  const isConnected = effectiveStatus === 'connected';
  const isFailed = effectiveStatus === 'failed';

  const dotClass = isConnected
    ? 'mcp-status-dot is-online'
    : isFailed
      ? 'mcp-status-dot is-error'
      : 'mcp-status-dot';

  const baseDesc = server.description
    || (server.server.command ? `${server.server.command} ${(server.server.args || []).join(' ')}`.trim() : '')
    || server.server.url
    || getStatusText(server, effectiveStatus, t);
  const desc = isFailed && statusInfo?.error
    ? `${getStatusText(server, effectiveStatus, t)} · ${statusInfo.error}`
    : isFailed
      ? `${getStatusText(server, effectiveStatus, t)} · ${baseDesc}`
      : baseDesc;

  return (
    <div
      className={`mcp-v2-row ${isFirst ? 'is-first' : ''} ${isExpanded ? 'is-expanded' : ''} ${pendingKind === 'deleted' ? 'is-deleted' : ''}`}
    >
      {/* Collapsed single row */}
      <div className="mcp-v2-top" onClick={onToggleExpand}>
        <div className="mcp-v2-row-left">
          <span className={dotClass} data-tooltip={getStatusText(server, effectiveStatus, t)} />
          <div className="mcp-v2-meta">
            <div className="mcp-v2-title-row">
              <span className="mcp-v2-name">{server.name || server.id}</span>
              {pendingKind === 'modified' && (
                <span className="mcp-v2-pending-tag is-modified">{t('mcp.pendingModified', { defaultValue: '待重启' })}</span>
              )}
              {pendingKind === 'added' && (
                <span className="mcp-v2-pending-tag is-modified">{t('mcp.pendingAdded', { defaultValue: '待启动' })}</span>
              )}
              {pendingKind === 'deleted' && (
                <span className="mcp-v2-pending-tag is-deleted">{t('mcp.pendingDeleted', { defaultValue: '待移除' })}</span>
              )}
            </div>
            <div className={`mcp-v2-desc ${isFailed ? 'is-error' : ''}`}>{desc}</div>
          </div>
        </div>

        <div className="mcp-v2-row-right">
          <label className="toggle-switch" onClick={(e) => e.stopPropagation()}>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => onToggleServer(e.target.checked)}
            />
            <span className="toggle-slider"></span>
          </label>
          <svg
            className={`mcp-v2-chevron ${isExpanded ? 'is-open' : ''}`}
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>
      </div>

      {/* Expanded lightweight ghost action strip */}
      {isExpanded && (
        <div className="mcp-v2-actions" onClick={(e) => e.stopPropagation()}>
          <div className="mcp-v2-actions-left">
            <button
              type="button"
              className="mcp-v2-ghost-btn"
              onClick={onRefresh}
              data-tooltip={t('mcp.refreshStatus')}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
              <span>{isFailed ? t('mcp.reconnect', { defaultValue: '重连' }) : t('common.refresh', { defaultValue: '刷新' })}</span>
            </button>
            <button
              type="button"
              className="mcp-v2-ghost-btn"
              onClick={onEdit}
              data-tooltip={t('chat.editConfig')}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
              </svg>
              <span>{t('common.edit', { defaultValue: '编辑' })}</span>
            </button>
            <button
              type="button"
              className="mcp-v2-ghost-btn"
              onClick={onCopy}
              data-tooltip={t('chat.copyConfig')}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              <span>{t('common.copy', { defaultValue: '复制' })}</span>
            </button>
          </div>

          <button
            type="button"
            className="mcp-v2-ghost-btn is-danger"
            onClick={onDelete}
            data-tooltip={t('chat.deleteServer')}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </svg>
            <span>{t('common.delete', { defaultValue: '删除' })}</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function hasEmptyToolsWarning(
  status: McpServerStatusInfo['status'] | undefined,
  toolsInfo: ServerToolsState[string] | undefined,
  enabled: boolean,
): boolean {
  return enabled && status === 'connected' && isEmptyToolsResult(toolsInfo);
}
