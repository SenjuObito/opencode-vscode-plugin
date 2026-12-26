import { CodiconSvg } from '../CodiconSvg';
import React from 'react';
import type { TFunction } from 'i18next';
import { BackIcon } from '../Icons';
import type { SessionTabData } from './types';
import { SessionTabBar } from './SessionTabBar';

export interface ChatHeaderProps {
  currentView: 'chat' | 'history' | 'settings';
  t: TFunction;
  tabs: SessionTabData[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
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
  onReorderTabs?: (sourceIndex: number, targetIndex: number) => void;
  onBack: () => void;
  onNewSession: () => void;
  onHistory: () => void;
  onSettings: () => void;
  onOpenSearch?: () => void;
  sessionLayout?: 'default' | 'vertical';
  sessionRailOpen?: boolean;
  onToggleSessionRail?: () => void;
}

export function ChatHeader({
  currentView,
  t,
  tabs,
  activeTabId,
  onSelectTab,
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
  onReorderTabs,
  onBack,
  onNewSession,
  onHistory,
  onSettings,
  onOpenSearch,
  sessionLayout = 'default',
  sessionRailOpen = false,
  onToggleSessionRail,
}: ChatHeaderProps): React.ReactElement | null {

  if (currentView === 'settings') {
    return null;
  }

  const activeTab = tabs.find((tab) => tab.id === activeTabId);
  const activeTabBusy = Boolean(activeTab?.loading || activeTab?.streamingActive);
  const activeTabTitle = activeTab?.title || t('common.newSession', { defaultValue: 'New Chat' });

  return (
    <div className="header">
      <div className="header-left">
        {currentView === 'history' ? (
          <button className="back-button" onClick={onBack} data-tooltip={t('common.back')}>
            <span className="back-icon-box"><BackIcon /></span> {t('common.back')}
          </button>
        ) : sessionLayout === 'vertical' ? (
          <div className="vertical-header-title">
            <button
              type="button"
              className="icon-button"
              onClick={onToggleSessionRail}
              data-tooltip={sessionRailOpen
                ? t('chat.sessionRail.collapse', { defaultValue: 'Collapse session rail' })
                : t('chat.sessionRail.expand', { defaultValue: 'Expand session rail' })}
              aria-label={sessionRailOpen
                ? t('chat.sessionRail.collapse', { defaultValue: 'Collapse session rail' })
                : t('chat.sessionRail.expand', { defaultValue: 'Expand session rail' })}
            >
              <CodiconSvg name="layout-sidebar-left" className="codicon codicon-layout-sidebar-left" />
            </button>
            {activeTabBusy && (
              <span
                className="session-rail-dot is-busy"
                data-tooltip={t('chat.sessionRail.running', { defaultValue: 'Running' })}
              />
            )}
            <span className="vertical-header-title-text" data-tooltip={activeTabTitle}>{activeTabTitle}</span>
          </div>
        ) : (
          <SessionTabBar
            tabs={tabs}
            activeTabId={activeTabId}
            onSelectTab={onSelectTab}
            onCloseTab={onCloseTab}
            onCloseOtherTabs={onCloseOtherTabs}
            onCloseTabsToLeft={onCloseTabsToLeft}
            onCloseTabsToRight={onCloseTabsToRight}
            onCloseAllTabs={onCloseAllTabs}
            onRenameTab={onRenameTab}
            onForkTab={onForkTab}
            onExportTab={onExportTab ?? (() => {})}
            onShareTab={onShareTab}
            onCopyShareLinkTab={onCopyShareLinkTab}
            onUnshareTab={onUnshareTab}
            onReorderTabs={onReorderTabs}
            t={t}
          />
        )}
      </div>

      <div className="header-right">
        {currentView === 'chat' && (
          <>
            <button
              className="icon-button"
              onClick={onNewSession}
              data-tooltip={t('common.newSession', { defaultValue: 'New Chat' })}
              aria-label={t('common.newSession', { defaultValue: 'New Chat' })}
            >
              <CodiconSvg name="plus" className="codicon codicon-plus" />
            </button>

            <span className="header-action-divider" aria-hidden="true" />

            {onOpenSearch && (
              <button
                className="icon-button"
                onClick={onOpenSearch}
                data-tooltip={t('chat.search.openTooltip', { defaultValue: 'Search in conversation' })}
                aria-label={t('chat.search.openTooltip', { defaultValue: 'Search in conversation' })}
              >
                <CodiconSvg name="search" className="codicon codicon-search" />
              </button>
            )}

            <button
              className="icon-button"
              onClick={onHistory}
              data-tooltip={t('common.history', { defaultValue: 'History' })}
              aria-label={t('common.history', { defaultValue: 'History' })}
            >
              <CodiconSvg name="history" className="codicon codicon-history" />
            </button>

            <button
              className="icon-button"
              onClick={onSettings}
              data-tooltip={t('common.settings', { defaultValue: 'Settings' })}
              aria-label={t('common.settings', { defaultValue: 'Settings' })}
            >
              <CodiconSvg name="settings-gear" className="codicon codicon-settings-gear" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
