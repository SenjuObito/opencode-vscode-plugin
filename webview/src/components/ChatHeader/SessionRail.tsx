import { CodiconSvg } from '../CodiconSvg';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import type { SessionTabData } from './types';
import { SessionTabContextMenu } from './SessionTabContextMenu';
import './SessionRail.less';

export interface SessionRailProps {
  open: boolean;
  onClose: () => void;
  tabs: SessionTabData[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onNewSession: () => void;
  onCloseTab: (tabId: string) => void;
  onCloseOtherTabs?: (tabId: string) => void;
  onCloseTabsToLeft?: (tabId: string) => void;
  onCloseTabsToRight?: (tabId: string) => void;
  onCloseAllTabs?: () => void;
  onRenameTab: (tabId: string, newTitle: string) => void;
  onForkTab: (tab: SessionTabData) => void;
  onExportTab?: (tab: SessionTabData) => void;
  onShareTab: (tab: SessionTabData) => void;
  onCopyShareLinkTab: (tab: SessionTabData) => void;
  onUnshareTab: (tab: SessionTabData) => void;
  t: TFunction;
}

interface CtxMenuState {
  x: number;
  y: number;
  tab: SessionTabData;
}

function isTabBusy(tab: SessionTabData): boolean {
  return Boolean(tab.loading || tab.streamingActive);
}

export function SessionRail({
  open,
  onClose,
  tabs,
  activeTabId,
  onSelectTab,
  onNewSession,
  onCloseTab,
  onCloseOtherTabs,
  onCloseTabsToLeft,
  onCloseTabsToRight,
  onCloseAllTabs,
  onRenameTab,
  onForkTab,
  onExportTab,
  onShareTab,
  onCopyShareLinkTab,
  onUnshareTab,
  t,
}: SessionRailProps) {
  const [filter, setFilter] = useState('');
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [isCompact, setIsCompact] = useState(() => (
    typeof window !== 'undefined' ? window.innerWidth <= 520 : false
  ));

  useEffect(() => {
    const onResize = () => setIsCompact(window.innerWidth <= 520);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const filteredTabs = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter((tab) => (tab.title || '').toLowerCase().includes(q));
  }, [tabs, filter]);

  const handleSelect = useCallback((tabId: string) => {
    onSelectTab(tabId);
    if (isCompact) onClose();
  }, [onSelectTab, isCompact, onClose]);

  const handleContextMenu = useCallback((e: React.MouseEvent, tab: SessionTabData) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({ x: e.clientX, y: e.clientY, tab });
  }, []);

  const commitRename = useCallback((tabId: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) onRenameTab(tabId, trimmed);
    setEditingTabId(null);
    setEditingTitle('');
  }, [editingTitle, onRenameTab]);

  return (
    <>
      {isCompact && open && (
        <div
          className="session-rail-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`session-rail${open ? ' is-open' : ''}${isCompact ? ' is-drawer' : ''}`}
        aria-label={t('chat.sessionRail.title', { defaultValue: 'Sessions' })}
      >
        <div className="session-rail-header">
          <span className="session-rail-heading">
            <span>{t('chat.sessionRail.title', { defaultValue: 'Sessions' })}</span>
            <span className="session-rail-count">{tabs.length}</span>
          </span>
          <div className="session-rail-header-actions">
            <button
              type="button"
              className="session-rail-icon-btn"
              onClick={onNewSession}
              data-tooltip={t('common.newSession', { defaultValue: 'New Chat' })}
              aria-label={t('common.newSession', { defaultValue: 'New Chat' })}
            >
              <CodiconSvg name="plus" className="codicon codicon-plus" />
            </button>
            <button
              type="button"
              className="session-rail-icon-btn"
              onClick={onClose}
              data-tooltip={t('chat.sessionRail.collapse', { defaultValue: 'Collapse session rail' })}
              aria-label={t('chat.sessionRail.collapse', { defaultValue: 'Collapse session rail' })}
            >
              <CodiconSvg name="layout-sidebar-left" className="codicon codicon-layout-sidebar-left" />
            </button>
          </div>
        </div>

        <div className="session-rail-search">
          <CodiconSvg name="search" className="codicon codicon-search session-rail-search-icon" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('chat.sessionRail.filterPlaceholder', { defaultValue: 'Filter sessions…' })}
            className="session-rail-search-input"
          />
        </div>

        <div className="session-rail-list" role="tablist">
          {filteredTabs.length === 0 ? (
            <div className="session-rail-empty">
              {t('chat.sessionRail.empty', { defaultValue: 'No matching sessions' })}
            </div>
          ) : (
            filteredTabs.map((tab) => {
              const active = tab.id === activeTabId;
              const busy = isTabBusy(tab);
              const title = tab.title || t('common.newSession', { defaultValue: 'New Chat' });
              const isEditing = editingTabId === tab.id;
              return (
                <div
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  data-tooltip={title}
                  className={`session-rail-item${active ? ' is-active' : ''}`}
                  onClick={() => { if (!isEditing) handleSelect(tab.id); }}
                  onContextMenu={(e) => handleContextMenu(e, tab)}
                >
                  <span
                    className={`session-rail-dot${busy ? ' is-busy' : ''}`}
                    data-tooltip={busy ? t('chat.sessionRail.running', { defaultValue: 'Running' }) : undefined}
                  />
                  {isEditing ? (
                    <input
                      autoFocus
                      className="session-rail-rename-input"
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onBlur={() => commitRename(tab.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(tab.id);
                        if (e.key === 'Escape') {
                          setEditingTabId(null);
                          setEditingTitle('');
                        }
                      }}
                    />
                  ) : (
                    <span className="session-rail-item-title">{title}</span>
                  )}
                  {!isEditing && (
                    <button
                      type="button"
                      className="session-rail-item-close"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      data-tooltip={t('chat.closeTab', { defaultValue: 'Close Tab' })}
                      aria-label={t('chat.closeTab', { defaultValue: 'Close Tab' })}
                    >
                      <CodiconSvg name="close" className="codicon codicon-close" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {ctxMenu && (
        <SessionTabContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          tab={ctxMenu.tab}
          tabs={tabs}
          onClose={() => setCtxMenu(null)}
          onRename={() => {
            setEditingTabId(ctxMenu.tab.id);
            setEditingTitle(ctxMenu.tab.title || '');
          }}
          onFork={() => onForkTab(ctxMenu.tab)}
          onExport={() => onExportTab?.(ctxMenu.tab)}
          onShare={() => onShareTab(ctxMenu.tab)}
          onCopyShareLink={() => onCopyShareLinkTab(ctxMenu.tab)}
          onUnshare={() => onUnshareTab(ctxMenu.tab)}
          onCloseTab={() => onCloseTab(ctxMenu.tab.id)}
          onCloseOthers={onCloseOtherTabs ? () => onCloseOtherTabs(ctxMenu.tab.id) : undefined}
          onCloseToLeft={onCloseTabsToLeft ? () => onCloseTabsToLeft(ctxMenu.tab.id) : undefined}
          onCloseToRight={onCloseTabsToRight ? () => onCloseTabsToRight(ctxMenu.tab.id) : undefined}
          onCloseAll={onCloseAllTabs}
          t={t}
        />
      )}
    </>
  );
}
