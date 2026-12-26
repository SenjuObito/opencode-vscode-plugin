/**
 * MCP Server Settings Component
 * Unified for opencode
 */

import { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { McpServer, McpPreset } from '../../types/mcp';
import { sendToJava } from '../../utils/bridge';
import { McpServerDialog } from './McpServerDialog';
import { McpPresetDialog } from './McpPresetDialog';
import { McpMarketplaceDialog } from './McpMarketplaceDialog';
import { McpImportDialog } from './McpImportDialog';
import { McpHelpDialog } from './McpHelpDialog';
import { McpConfirmDialog } from './McpConfirmDialog';
import { ToastContainer, type ToastMessage } from '../Toast';
import { copyToClipboard } from '../../utils/copyUtils';

// Types and utility functions
import type { McpSettingsSectionProps, RefreshLog, McpTool } from './types';
import { getCacheKeys, getToolIcon } from './utils';

// Hooks
import { useServerData } from './hooks/useServerData';
import { useServerManagement } from './hooks/useServerManagement';
import { useToolsUpdate } from './hooks/useToolsUpdate';

// Sub-components
import { ServerCard } from './ServerCard';
import { getMcpMessagePrefix, resolveInitialMcpProvider } from './providerSelection';

/**
 * MCP Server Settings Component
 */
export function McpSettingsSection({ currentProvider: _currentProvider = 'opencode' }: McpSettingsSectionProps) {
  const selectedProvider = resolveInitialMcpProvider();

  return (
    <div className="mcp-settings-shell">
      <McpProviderPanel currentProvider={selectedProvider} />
    </div>
  );
}

function McpProviderPanel({ currentProvider: _currentProvider }: { currentProvider: string }) {
  const { t } = useTranslation();

  // Generate message type prefix based on provider
  const messagePrefix = useMemo(() => getMcpMessagePrefix(), []);

  // Get provider-specific cache keys
  const cacheKeys = useMemo(() => getCacheKeys(), []);

  // Tool tooltip popup state
  const [hoveredTool, setHoveredTool] = useState<{ serverId: string; tool: McpTool; position: { x: number; y: number } } | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Dialog state
  const [showServerDialog, setShowServerDialog] = useState(false);
  const [showPresetDialog, setShowPresetDialog] = useState(false);
  const [showMarketplaceDialog, setShowMarketplaceDialog] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [showHelpDialog, setShowHelpDialog] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [editingServer, setEditingServer] = useState<McpServer | null>(null);
  const [deletingServer, setDeletingServer] = useState<McpServer | null>(null);

  // Pending restart state from host after config mutations (add/update/delete)
  const [pendingRestart, setPendingRestart] = useState(false);
  const [restartingOpenCode, setRestartingOpenCode] = useState(false);
  const [justRestarted, setJustRestarted] = useState(false);
  const [pendingChanges, setPendingChanges] = useState<Record<string, 'added' | 'modified' | 'deleted'>>({});

  // Toast state management
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Toast helper functions
  const addToast = useCallback((message: string, type: ToastMessage['type'] = 'info') => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  // Log helper callback (kept as no-op to preserve hook contract after removing log UI)
  const addLog = useCallback((
    _message: string,
    _type: RefreshLog['type'] = 'info',
    _details?: string,
    _serverName?: string,
    _requestInfo?: string,
    _errorReason?: string
  ) => {}, []);

  // Use server data hook
  const {
    servers,
    serverStatus,
    loading,
    statusLoading,
    expandedServers,
    serverTools,
    setServerTools,
    setExpandedServers,
    loadServers,
    loadServerStatus,
    loadServerTools,
  } = useServerData({
    messagePrefix,
    cacheKeys,
    t,
    onLog: addLog,
  });

  // Use server management hook
  const {
    serverRefreshStates,
    handleRefresh,
    handleRefreshSingleServer,
    handleToggleServer,
  } = useServerManagement({
    messagePrefix,
    cacheKeys,
    setServerTools,
    loadServers,
    loadServerStatus,
    loadServerTools,
    onLog: addLog,
    onToast: addToast,
    t,
  });

  // Use tools list update hook
  useToolsUpdate({
    cacheKeys,
    setServerTools,
    onLog: addLog,
  });

  // Listen for host-pushed pending restart state
  useEffect(() => {
    const win = window as unknown as Record<string, unknown>;
    const prev = win.updateMcpPendingRestart;
    win.updateMcpPendingRestart = (raw: string | Record<string, unknown>) => {
      try {
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!data || typeof data !== 'object') return;
        const obj = data as Record<string, unknown>;
        setPendingRestart(Boolean(obj.pending));
        setRestartingOpenCode(Boolean(obj.restarting));
        if (obj.restarted === true) {
          setJustRestarted(true);
          addToast(t('mcp.restartedSuccess', { defaultValue: '已重启 OpenCode 并刷新 MCP 列表' }), 'success');
        }
        if (typeof obj.error === 'string' && obj.error) {
          addToast(obj.error, 'error');
        }
        if (obj.changes && typeof obj.changes === 'object' && !Array.isArray(obj.changes)) {
          setPendingChanges(obj.changes as Record<string, 'added' | 'modified' | 'deleted'>);
        }
      } catch {
        // ignore malformed payload
      }
    };
    return () => {
      if (prev !== undefined) {
        win.updateMcpPendingRestart = prev;
      } else {
        delete win.updateMcpPendingRestart;
      }
    };
  }, [addToast, t]);

  const handleRestartOpenCode = useCallback(() => {
    if (restartingOpenCode) return;
    setRestartingOpenCode(true);
    setJustRestarted(false);
    sendToJava(`restart_opencode_for_${messagePrefix}mcp`, {});
  }, [restartingOpenCode, messagePrefix]);

  // Toggle server expand/collapse
  const toggleExpand = useCallback((serverId: string) => {
    const isExpanding = !expandedServers.has(serverId);
    if (isExpanding) {
      setExpandedServers(new Set([serverId]));
      try {
        localStorage.setItem(cacheKeys.LAST_SERVER_ID, serverId);
      } catch {
        // ignore
      }
    } else {
      const newExpanded = new Set(expandedServers);
      newExpanded.delete(serverId);
      setExpandedServers(newExpanded);
    }
  }, [expandedServers, cacheKeys, setExpandedServers]);

  // Edit server
  const handleEdit = useCallback((server: McpServer) => {
    setEditingServer(server);
    setShowServerDialog(true);
  }, []);

  // Delete server
  const handleDelete = useCallback((server: McpServer) => {
    setDeletingServer(server);
    setShowConfirmDialog(true);
  }, []);

  // Confirm deletion
  const confirmDelete = useCallback(() => {
    if (deletingServer) {
      sendToJava(`delete_${messagePrefix}mcp_server`, { id: deletingServer.id });
      addToast(`${t('mcp.deleted')} ${deletingServer.name || deletingServer.id}`, 'success');

      setTimeout(() => {
        loadServers();
      }, 100);
    }
    setShowConfirmDialog(false);
    setDeletingServer(null);
  }, [deletingServer, messagePrefix, addToast, t, loadServers]);

  // Cancel deletion
  const cancelDelete = useCallback(() => {
    setShowConfirmDialog(false);
    setDeletingServer(null);
  }, []);

  // Add server manually
  const handleAddManual = useCallback(() => {
    setEditingServer(null);
    setShowServerDialog(true);
  }, []);

  // Add server from marketplace
  const handleAddFromMarket = useCallback(() => {
    setShowMarketplaceDialog(true);
  }, []);

  // Import servers from a GitHub Copilot configuration
  const handleImportFromCopilot = useCallback(() => {
    setShowImportDialog(true);
  }, []);

  // Persist imported servers via the same save path as handleSaveServer
  const handleImportServers = useCallback((importedServers: McpServer[]) => {
    importedServers.forEach((server) => {
      sendToJava(`add_${messagePrefix}mcp_server`, server);
    });
    addToast(`${t('mcp.added')} ${importedServers.length}`, 'success');
    setTimeout(() => {
      loadServers();
    }, 100);
  }, [messagePrefix, addToast, t, loadServers]);

  // Save server
  const handleSaveServer = useCallback((server: McpServer) => {
    if (editingServer) {
      if (editingServer.id !== server.id) {
        sendToJava(`delete_${messagePrefix}mcp_server`, { id: editingServer.id });
        sendToJava(`add_${messagePrefix}mcp_server`, server);
        addToast(`${t('mcp.updated')} ${server.name || server.id}`, 'success');
      } else {
        sendToJava(`update_${messagePrefix}mcp_server`, server);
        addToast(`${t('mcp.saved')} ${server.name || server.id}`, 'success');
      }
    } else {
      sendToJava(`add_${messagePrefix}mcp_server`, server);
      addToast(`${t('mcp.added')} ${server.name || server.id}`, 'success');
    }

    setTimeout(() => {
      loadServers();
    }, 100);

    setShowServerDialog(false);
    setEditingServer(null);
  }, [editingServer, messagePrefix, addToast, t, loadServers]);

  // Select preset
  const handleSelectPreset = useCallback((preset: McpPreset) => {
    const server: McpServer = {
      id: preset.id,
      name: preset.name,
      description: preset.description,
      tags: preset.tags,
      server: { ...preset.server },
      enabled: true,
    };
    sendToJava(`add_${messagePrefix}mcp_server`, server);
    addToast(`${t('mcp.added')} ${preset.name}`, 'success');

    setTimeout(() => {
      loadServers();
    }, 100);

    setShowPresetDialog(false);
  }, [messagePrefix, addToast, t, loadServers]);

  // Copy URL
  const handleCopyUrl = useCallback(async (url: string) => {
    const success = await copyToClipboard(url);
    if (success) {
      addToast(t('mcp.linkCopied'), 'success');
    } else {
      addToast(t('mcp.copyFailed'), 'error');
    }
  }, [addToast, t]);

  // Copy server config (redact sensitive values in env/headers)
  const handleCopyConfig = useCallback(async (server: McpServer) => {
    const { env, headers, ...safeFields } = server.server;
    const serverConfig: Record<string, unknown> = { ...safeFields };
    if (env) {
      serverConfig.env = Object.fromEntries(
        Object.keys(env).map(k => [k, '***'])
      );
    }
    if (headers) {
      serverConfig.headers = Object.fromEntries(
        Object.keys(headers).map(k => [k, '***'])
      );
    }
    const config = {
      mcp: {
        [server.id]: serverConfig,
      },
    };
    const jsonContent = JSON.stringify(config, null, 2);
    const success = await copyToClipboard(jsonContent);
    if (success) {
      addToast(t('mcp.configCopied'), 'success');
    } else {
      addToast(t('mcp.copyFailed'), 'error');
    }
  }, [addToast, t]);

  // Tool hover handler
  const handleToolHover = useCallback((tool: McpTool | null, position?: { x: number; y: number }, serverId?: string) => {
    if (tool && position && serverId) {
      setHoveredTool({ serverId, tool, position });
    } else {
      setHoveredTool(null);
    }
  }, []);

  const connectedCount = useMemo(
    () => servers.filter((s) => serverStatus.get(s.id)?.status === 'connected').length,
    [servers, serverStatus],
  );

  return (
    <div className="mcp-settings-section">
      {/* Clean single-line toolbar (no duplicate title) */}
      <div className="mcp-v2-header">
        <div className="mcp-v2-status-summary">
          <span className="mcp-v2-status-dot-accent" />
          <span className="mcp-v2-status-text">
            <strong>{connectedCount}</strong> / {servers.length} {t('mcp.connected', { defaultValue: '已连接' })}
          </span>
          <button
            type="button"
            className="mcp-v2-info-btn"
            onClick={() => setShowHelpDialog(true)}
            data-tooltip={t('mcp.whatIsMcp')}
            aria-label={t('common.help', { defaultValue: '帮助' })}
          >
            <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
          </button>
        </div>
        <div className="mcp-v2-toolbar">
          <button
            type="button"
            className="mcp-v2-ghost-btn"
            onClick={() => setShowPresetDialog(true)}
            data-tooltip={t('mcp.preset', { defaultValue: '从内置模板快速添加' })}
          >
            <svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
            </svg>
            <span>{t('mcp.presetShort', { defaultValue: '预设' })}</span>
          </button>
          <button
            type="button"
            className="mcp-v2-ghost-btn"
            onClick={handleImportFromCopilot}
            data-tooltip={t('mcp.import.menuLabel')}
          >
            <svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>{t('common.import', { defaultValue: '导入' })}</span>
          </button>
          <button
            type="button"
            className="mcp-v2-ghost-btn"
            onClick={handleAddFromMarket}
            data-tooltip={t('mcp.addFromMarket')}
          >
            <svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            <span>{t('mcp.market.title', { defaultValue: '市场' })}</span>
          </button>
          <span className="mcp-v2-divider" />
          <button
            type="button"
            className="mcp-v2-icon-btn"
            onClick={handleRefresh}
            disabled={loading || statusLoading}
            data-tooltip={t('mcp.refreshStatus')}
            aria-label={t('common.refresh', { defaultValue: '刷新' })}
          >
            <svg className={loading || statusLoading ? 'mcp-v2-spin' : ''} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
          </button>
          <button
            type="button"
            className="mcp-v2-btn mcp-v2-btn--primary"
            onClick={handleAddManual}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>{t('mcp.add')}</span>
          </button>
        </div>
      </div>

      {/* Subtle restart banner shown after config add/update/delete */}
      {pendingRestart && (
        <div className="mcp-v2-restart-banner">
          <div className="mcp-v2-restart-text">
            <span className="mcp-v2-status-dot-accent" />
            <span>{t('mcp.pendingRestartHint', { defaultValue: '配置已变更，重启 OpenCode 后生效' })}</span>
          </div>
          <button
            type="button"
            className="mcp-v2-btn mcp-v2-btn--primary"
            onClick={handleRestartOpenCode}
            disabled={restartingOpenCode}
          >
            <svg className={restartingOpenCode ? 'mcp-v2-spin' : ''} width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
            <span>
              {restartingOpenCode
                ? t('mcp.restarting', { defaultValue: '重启中…' })
                : t('mcp.restartOpenCode', { defaultValue: '重启 OpenCode' })}
            </span>
          </button>
        </div>
      )}

      {!pendingRestart && justRestarted && (
        <div className="mcp-v2-restarted-banner">
          <span>{t('mcp.restartedSuccess', { defaultValue: '已重启 OpenCode 并刷新 MCP 列表' })}</span>
          <button
            type="button"
            className="mcp-v2-ghost-btn"
            onClick={() => setJustRestarted(false)}
          >
            {t('common.close', { defaultValue: '关闭' })}
          </button>
        </div>
      )}

      <div className="mcp-panels-container">
        <div className="mcp-server-panel">
          {!loading || servers.length > 0 ? (
            servers.length > 0 ? (
              <div className="mcp-v2-group">
                {servers.map((server, idx) => (
                  <ServerCard
                    key={server.id}
                    server={server}
                    isFirst={idx === 0}
                    isExpanded={expandedServers.has(server.id)}
                    serverStatus={serverStatus}
                    refreshState={serverRefreshStates[server.id]}
                    toolsInfo={serverTools[server.id]}
                    pendingKind={pendingChanges[server.id]}
                    t={t}
                    onToggleExpand={() => toggleExpand(server.id)}
                    onToggleServer={(enabled) => handleToggleServer(server, enabled)}
                    onEdit={() => handleEdit(server)}
                    onDelete={() => handleDelete(server)}
                    onCopy={() => handleCopyConfig(server)}
                    onRefresh={() => handleRefreshSingleServer(server)}
                    onLoadTools={(forceRefresh) => loadServerTools(server, forceRefresh)}
                    onCopyUrl={handleCopyUrl}
                    onToolHover={(tool, position) => handleToolHover(tool, position, server.id)}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <span className="codicon codicon-server"></span>
                <p>{t('mcp.noServers')}</p>
                <p className="hint">{t('mcp.addServerHint')}</p>
              </div>
            )
          ) : null}

          {loading && servers.length === 0 && (
            <div className="loading-state">
              <span className="codicon codicon-loading codicon-modifier-spin"></span>
              <p>{t('mcp.loading')}</p>
            </div>
          )}
        </div>
      </div>

      {/* Dialogs */}
      {showServerDialog && (
        <McpServerDialog
          server={editingServer}
          existingIds={servers.map(s => s.id)}
          onClose={() => {
            setShowServerDialog(false);
            setEditingServer(null);
          }}
          onSave={handleSaveServer}
        />
      )}

      {showPresetDialog && (
        <McpPresetDialog
          onClose={() => setShowPresetDialog(false)}
          onSelect={handleSelectPreset}
        />
      )}

      {showMarketplaceDialog && (
        <McpMarketplaceDialog
          existingIds={servers.map(s => s.id)}
          onClose={() => setShowMarketplaceDialog(false)}
          onSelect={handleSaveServer}
        />
      )}

      {showImportDialog && (
        <McpImportDialog
          existingIds={servers.map(s => s.id)}
          onClose={() => setShowImportDialog(false)}
          onImport={handleImportServers}
        />
      )}

      {showHelpDialog && (
        <McpHelpDialog onClose={() => setShowHelpDialog(false)} />
      )}

      {showConfirmDialog && deletingServer && (
        <McpConfirmDialog
          title={t('mcp.deleteTitle')}
          message={t('mcp.deleteMessage', { name: deletingServer.name || deletingServer.id })}
          confirmText={t('mcp.deleteConfirm')}
          cancelText={t('mcp.cancel')}
          onConfirm={confirmDelete}
          onCancel={cancelDelete}
        />
      )}

      {/* Toast notifications */}
      <ToastContainer messages={toasts} onDismiss={dismissToast} />

      {/* Tool tooltip popup */}
      {hoveredTool && (() => {
        const tooltipStyle: React.CSSProperties = {
          left: `${Math.min(hoveredTool.position.x, window.innerWidth - 420)}px`,
          top: `${hoveredTool.position.y}px`,
        };
        return (
        <div
          ref={tooltipRef}
          className="mcp-tool-tooltip"
          style={tooltipStyle}
        >
          <div className="tooltip-header">
            <span className="tooltip-icon">
              <span className={`codicon tool-icon ${getToolIcon(hoveredTool.tool.name)}`}></span>
            </span>
            <span className="tooltip-name">{hoveredTool.tool.name}</span>
          </div>
          {hoveredTool.tool.description && (
            <div className="tooltip-description">{hoveredTool.tool.description}</div>
          )}
          {hoveredTool.tool.inputSchema && (
            <div className="tooltip-params">
              {renderInputSchema(hoveredTool.tool.inputSchema, t)}
            </div>
          )}
        </div>
        );
      })()}
    </div>
  );
}

/**
 * Render inputSchema as a parameter list
 */
function renderInputSchema(
  schema: Record<string, unknown> | undefined,
  t: (key: string) => string
): React.ReactElement {
  if (!schema) {
    return <div className="tooltip-no-params">{t('mcp.noParams')}</div>;
  }

  const properties = schema.properties as Record<string, { type?: string; description?: string }> | undefined;
  const required = (schema.required as string[]) || [];

  if (!properties || Object.keys(properties).length === 0) {
    return <div className="tooltip-no-params">{t('mcp.noParams')}</div>;
  }

  return (
    <>
      {Object.entries(properties).map(([paramName, paramDef]) => {
        const isRequired = required.includes(paramName);
        const paramType = paramDef.type || 'unknown';
        const paramDesc = paramDef.description;

        return (
          <div key={paramName} className="tooltip-param">
            <div className="tooltip-param-name">{paramName}</div>
            {paramDesc && <div className="tooltip-param-desc">{paramDesc}</div>}
            <div className="tooltip-param-meta">
              <span className="tooltip-param-type">{paramType}</span>
              <span className={isRequired ? 'tooltip-param-required' : 'tooltip-param-optional'}>
                {isRequired ? t('mcp.required') : t('mcp.optional')}
              </span>
            </div>
          </div>
        );
      })}
    </>
  );
}
