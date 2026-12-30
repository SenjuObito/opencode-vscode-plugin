import { useCallback, useEffect } from 'react';
import type { SessionTabData } from '../../components/ChatHeader/types';
import { createTabId, getTabStore } from '../../store/tabStore';
import { TabTranscript } from '../../store/tabTranscript';
import type { TabDraftStore } from '../../store/tabDraftStore';
import { getFirstPreferredModelId, resolveSessionModel } from '../../components/ChatInputBox/modelSelectUtils';
import { getRecommendedReasoningEffort } from '../../components/ChatInputBox/types';
import { sendHostCommand, sendInterrupt, sendTabCommand } from '../../utils/bridge';
import { resolveDefaultMode } from '../../components/ChatInputBox/providers/agentProvider';
import { ensureTranscript } from '../../store/transcriptSync';
import { clearSessionSequenceBarrier } from '../windowCallbacks/sequenceBarrier';
import { clearTransition } from '../windowCallbacks/tabTransition';
import { clearTabMergeCache } from '../../utils/messageMergeCache';
import { registerHostEvents } from '../../utils/hostEventRegistry';
import type { UseSessionTabsOptions } from './types';
import type { useTabBarState } from './useTabBarState';

export interface UseTabLifecycleOptions extends Pick<
  UseSessionTabsOptions,
  | 'currentProvider'
  | 'availableModels'
  | 'defaultAutoOpenFileEnabled'
  | 't'
  | 'setCurrentSessionId'
  | 'setCustomSessionTitle'
  | 'mutateTranscript'
  | 'restoreScrollState'
  | 'setLoading'
  | 'setStreamingActive'
  | 'setIsThinking'
  | 'setStatus'
  | 'setRevertBoundaryId'
  | 'setTaskEvents'
  | 'setSseTodos'
  | 'subagentHistories'
  | 'setSubagentHistories'
  | 'setFilteredFileChanges'
  | 'setSelectedModel'
  | 'setPermissionMode'
  | 'setReasoningEffort'
  | 'setContextInfo'
  | 'setLoadingStartTime'
  | 'setUsagePercentage'
  | 'setUsageUsedTokens'
  | 'setUsageMaxTokens'
  | 'setCurrentView'
  | 'chatInputRef'
  | 'deleteTabRuntime'
  | 'setTabRuntimeStreaming'
  | 'currentSessionIdRef'
> {
  tabBar: ReturnType<typeof useTabBarState>;
  draftStore: TabDraftStore;
  saveCurrentTabSnapshot: () => void;
  selectTab: (tabId: string, options?: { fromHost?: boolean }) => void;
  syncHostActiveTabTo: (tabId: string | null | undefined) => void;
  syncPermissionModeTo: (tabId: string | null | undefined, sessionId: string | null | undefined, mode: string) => void;
}

export function useTabLifecycle(options: UseTabLifecycleOptions) {
  const {
    currentProvider,
    availableModels,
    defaultAutoOpenFileEnabled,
    t,
    setCurrentSessionId,
    setCustomSessionTitle,
    mutateTranscript,
    restoreScrollState,
    setLoading,
    setStreamingActive,
    setIsThinking,
    setStatus,
    setRevertBoundaryId,
    setTaskEvents,
    setSseTodos,
    setSubagentHistories,
    setFilteredFileChanges,
    setSelectedModel,
    setPermissionMode,
    setReasoningEffort,
    setContextInfo,
    setLoadingStartTime,
    setUsagePercentage,
    setUsageUsedTokens,
    setUsageMaxTokens,
    setCurrentView,
    chatInputRef,
    deleteTabRuntime,
    setTabRuntimeStreaming,
    currentSessionIdRef,
    tabBar,
    draftStore,
    saveCurrentTabSnapshot,
    selectTab,
    syncHostActiveTabTo,
    syncPermissionModeTo,
  } = options;

  const {
    tabsRef,
    activeTabIdRef,
    setTabs,
    setActiveTabId,
    closeTabRef,
  } = tabBar;

  const createTab = useCallback(() => {
    saveCurrentTabSnapshot();

    const existingUnbound = tabsRef.current.find((t) => !t.sessionId);
    if (existingUnbound) {
      selectTab(existingUnbound.id);
      return;
    }

    const defaultModel = getFirstPreferredModelId(
      currentProvider || 'opencode',
      availableModels || [],
    ) || '';

    const selectedModelInfo = availableModels?.find(
      (m) => m.id === defaultModel || m.id.endsWith('/' + defaultModel) || defaultModel.endsWith('/' + m.id)
    );
    const defaultEffort = getRecommendedReasoningEffort(selectedModelInfo?.variants) || 'default';

    const defaultMode = resolveDefaultMode();
    const newId = createTabId();
    sendTabCommand(newId, 'tab.create');
    const newTab: SessionTabData = {
      id: newId,
      sessionId: null,
      transcript: new TabTranscript(),
      title: t('common.newSession', { defaultValue: '新会话' }),
      isShared: false,
      loading: false,
      streamingActive: false,
      pendingPermissions: [],
      pendingQuestions: [],
      autoOpenFileEnabled: defaultAutoOpenFileEnabled ?? false,
      selectedModel: defaultModel,
      permissionMode: defaultMode,
      reasoningEffort: defaultEffort,
      filteredFileChanges: [],
      contextInfo: null,
    };

    const updatedTabs = [...tabsRef.current, newTab];
    tabsRef.current = updatedTabs;
    activeTabIdRef.current = newId;
    setTabs(updatedTabs);
    setActiveTabId(newId);
    if (currentSessionIdRef) {
      currentSessionIdRef.current = null;
    }
    setCurrentSessionId?.(null);
    setCustomSessionTitle(null);
    getTabStore().clearActiveTabMessages();
    restoreScrollState?.(null);
    setLoading?.(false);
    setStreamingActive?.(false);
    setIsThinking?.(false);
    setStatus?.('');
    setRevertBoundaryId?.(null);
    setTaskEvents?.({});
    setSseTodos?.(null);
    setSubagentHistories?.({});
    setFilteredFileChanges?.([]);

    if (defaultModel) {
      setSelectedModel?.(defaultModel);
    }
    setPermissionMode?.(defaultMode);
    setReasoningEffort?.(defaultEffort);

    setLoadingStartTime?.(null);
    window.__turnStartedAt = undefined;
    setUsagePercentage?.(0);
    setUsageUsedTokens?.(undefined);
    setUsageMaxTokens?.(undefined);

    chatInputRef?.current?.setValue?.('');
    setCurrentView?.('chat');

    syncHostActiveTabTo(newId);
  }, [
    saveCurrentTabSnapshot,
    tabsRef,
    selectTab,
    currentProvider,
    availableModels,
    t,
    defaultAutoOpenFileEnabled,
    activeTabIdRef,
    setTabs,
    setActiveTabId,
    currentSessionIdRef,
    setCurrentSessionId,
    setCustomSessionTitle,
    mutateTranscript,
    restoreScrollState,
    setLoading,
    setStreamingActive,
    setIsThinking,
    setStatus,
    setRevertBoundaryId,
    setTaskEvents,
    setSseTodos,
    setSubagentHistories,
    setFilteredFileChanges,
    setSelectedModel,
    setPermissionMode,
    setReasoningEffort,
    setLoadingStartTime,
    setUsagePercentage,
    setUsageUsedTokens,
    setUsageMaxTokens,
    chatInputRef,
    setCurrentView,
    syncHostActiveTabTo,
  ]);

  useEffect(() => {
    window.__openNewSessionTab = createTab;
    return () => {
      if (window.__openNewSessionTab === createTab) {
        delete window.__openNewSessionTab;
      }
    };
  }, [createTab]);

  const cleanupSingleTabResources = useCallback((tabId: string) => {
    const closingTab = tabsRef.current.find((t) => t.id === tabId);
    if (closingTab?.loading && closingTab.sessionId) {
      sendInterrupt({ tabId, sessionId: closingTab.sessionId });
    }
    if (closingTab?.sessionId) {
      clearSessionSequenceBarrier(closingTab.sessionId);
    }
    sendTabCommand(tabId, 'tab.close');
    deleteTabRuntime?.(tabId);
    clearTransition(tabId);
    clearTabMergeCache(tabId);
    draftStore.delete(tabId);
  }, [
    tabsRef,
    sendInterrupt,
    sendTabCommand,
    deleteTabRuntime,
    clearTransition,
    clearTabMergeCache,
    draftStore,
  ]);

  const activateTab = useCallback((nextActive: SessionTabData) => {
    // A reloaded view holds tab shells, not transcripts. The single request
    // path asks the host for this tab's record document; a tab that already
    // received one is current and asks nothing.
    if (nextActive.sessionId) {
      ensureTranscript(nextActive.id);
    }

    activeTabIdRef.current = nextActive.id;
    setActiveTabId(nextActive.id);
    syncHostActiveTabTo(nextActive.id);
    if (currentSessionIdRef) {
      currentSessionIdRef.current = nextActive.sessionId;
    }
    setCurrentSessionId?.(nextActive.sessionId);
    setCustomSessionTitle(nextActive.title || null);
    restoreScrollState?.(nextActive.scrollState ?? null);
    if (nextActive.streamingActive) {
      setTabRuntimeStreaming?.(nextActive.id, true);
    }
    setLoading?.(nextActive.loading ?? false);
    setStreamingActive?.(nextActive.streamingActive ?? false);
    setIsThinking?.(nextActive.isThinking ?? false);
    setStatus?.(nextActive.status ?? '');
    setRevertBoundaryId?.(nextActive.revertBoundaryId ?? null);
    setTaskEvents?.(nextActive.taskEvents ?? {});
    setSseTodos?.(nextActive.sseTodos ?? null);
    setSubagentHistories?.(nextActive.subagentHistories ?? {});
    setFilteredFileChanges?.(nextActive.filteredFileChanges ?? []);

    const nextMode = nextActive.permissionMode || 'default';
    setPermissionMode?.(nextMode);
    syncPermissionModeTo(nextActive.id, nextActive.sessionId, nextMode);

    const nextEffort = nextActive.reasoningEffort || 'default';
    setReasoningEffort?.(nextEffort);

    const resolvedModel = resolveSessionModel(
      nextActive.selectedModel,
      currentProvider || 'opencode',
      availableModels || [],
    );
    if (resolvedModel) {
      setSelectedModel?.(resolvedModel, { silent: true });
    }

    if (nextActive.contextInfo) {
      setContextInfo?.(nextActive.contextInfo);
    }

    const nextTurnStartedAt = nextActive.turnStartedAt ?? null;
    setLoadingStartTime?.(nextTurnStartedAt);
    window.__turnStartedAt = nextTurnStartedAt ?? undefined;

    setUsagePercentage?.(nextActive.usagePercentage ?? 0);
    setUsageUsedTokens?.(nextActive.usageUsedTokens);
    setUsageMaxTokens?.(nextActive.usageMaxTokens);

  }, [
    activeTabIdRef,
    setActiveTabId,
    syncHostActiveTabTo,
    currentSessionIdRef,
    setCurrentSessionId,
    setCustomSessionTitle,
    mutateTranscript,
    restoreScrollState,
    setTabRuntimeStreaming,
    setLoading,
    setStreamingActive,
    setIsThinking,
    setStatus,
    setRevertBoundaryId,
    setTaskEvents,
    setSseTodos,
    setSubagentHistories,
    setFilteredFileChanges,
    setPermissionMode,
    syncPermissionModeTo,
    setReasoningEffort,
    currentProvider,
    availableModels,
    setSelectedModel,
    setContextInfo,
    setLoadingStartTime,
    setUsagePercentage,
    setUsageUsedTokens,
    setUsageMaxTokens,
  ]);

  const createAndActivateFreshTab = useCallback((): SessionTabData => {
    const defaultModel = getFirstPreferredModelId(
      currentProvider || 'opencode',
      availableModels || [],
    ) || '';
    const selectedModelInfo = availableModels?.find(
      (m) => m.id === defaultModel || m.id.endsWith('/' + defaultModel) || defaultModel.endsWith('/' + m.id)
    );
    const defaultEffort = getRecommendedReasoningEffort(selectedModelInfo?.variants) || 'default';
    const defaultMode = resolveDefaultMode();
    const freshTab: SessionTabData = {
      id: createTabId(),
      sessionId: null,
      transcript: new TabTranscript(),
      title: t('common.newSession', { defaultValue: '新会话' }),
      isShared: false,
      autoOpenFileEnabled: defaultAutoOpenFileEnabled ?? false,
      selectedModel: defaultModel,
      permissionMode: defaultMode,
      reasoningEffort: defaultEffort,
      filteredFileChanges: [],
      contextInfo: null,
    };
    sendTabCommand(freshTab.id, 'tab.create');
    setActiveTabId(freshTab.id);
    activeTabIdRef.current = freshTab.id;
    if (currentSessionIdRef) {
      currentSessionIdRef.current = null;
    }
    setCurrentSessionId?.(null);
    setCustomSessionTitle(null);
    getTabStore().clearActiveTabMessages();
    restoreScrollState?.(null);
    setLoading?.(false);
    setStreamingActive?.(false);
    setIsThinking?.(false);
    setStatus?.('');
    setRevertBoundaryId?.(null);
    setTaskEvents?.({});
    setSseTodos?.(null);
    setSubagentHistories?.({});
    setFilteredFileChanges?.([]);
    if (defaultModel) {
      setSelectedModel?.(defaultModel);
    }
    setPermissionMode?.(defaultMode);
    setReasoningEffort?.(defaultEffort);
    setLoadingStartTime?.(null);
    window.__turnStartedAt = undefined;
    setUsagePercentage?.(0);
    setUsageUsedTokens?.(undefined);
    setUsageMaxTokens?.(undefined);
    return freshTab;
  }, [
    currentProvider,
    availableModels,
    t,
    defaultAutoOpenFileEnabled,
    sendTabCommand,
    setActiveTabId,
    activeTabIdRef,
    currentSessionIdRef,
    setCurrentSessionId,
    setCustomSessionTitle,
    mutateTranscript,
    restoreScrollState,
    setLoading,
    setStreamingActive,
    setIsThinking,
    setStatus,
    setRevertBoundaryId,
    setTaskEvents,
    setSseTodos,
    setSubagentHistories,
    setFilteredFileChanges,
    setSelectedModel,
    setPermissionMode,
    setReasoningEffort,
    setLoadingStartTime,
    setUsagePercentage,
    setUsageUsedTokens,
    setUsageMaxTokens,
  ]);

  const closeTab = useCallback(
    (tabId: string) => {
      cleanupSingleTabResources(tabId);

      // Activate after the list commits: activateTab writes through the
      // message/session projections, which re-enter setTabs.
      let tabToActivate: SessionTabData | null = null;
      setTabs((prev) => {
        if (prev.length <= 1) {
          const freshTab = createAndActivateFreshTab();
          return [freshTab];
        }

        const nextTabs = prev.filter((t) => t.id !== tabId);
        if (tabId === activeTabIdRef.current) {
          const closedIndex = prev.findIndex((t) => t.id === tabId);
          const nextActive = nextTabs[Math.max(0, closedIndex - 1)];
          if (nextActive) {
            tabToActivate = nextActive;
          }
        }
        return nextTabs;
      });

      if (tabToActivate) {
        activateTab(tabToActivate);
      }
    },
    [
      cleanupSingleTabResources,
      setTabs,
      createAndActivateFreshTab,
      activeTabIdRef,
      activateTab,
    ]
  );

  const closeTabsBatch = useCallback(
    (closingTabIds: string[], explicitNextActiveId?: string) => {
      const closingSet = new Set(closingTabIds);
      if (closingSet.size === 0) return;

      for (const id of closingTabIds) {
        cleanupSingleTabResources(id);
      }

      // Pick the next active tab inside the updater, but project it afterwards:
      // activateTab writes through the message/session projections, and those
      // re-enter setTabs. Doing that inside the updater committed the new
      // transcript against the tab list that was being replaced.
      let tabToActivate: SessionTabData | null = null;
      setTabs((prev) => {
        const remainingTabs = prev.filter((t) => !closingSet.has(t.id));
        if (remainingTabs.length === 0) {
          const freshTab = createAndActivateFreshTab();
          return [freshTab];
        }

        const previousActiveId = activeTabIdRef.current;
        let nextActive = remainingTabs.find((t) => t.id === explicitNextActiveId);
        if (!nextActive) {
          if (closingSet.has(previousActiveId)) {
            const prevActiveIndex = prev.findIndex((t) => t.id === previousActiveId);
            nextActive = remainingTabs[Math.max(0, Math.min(prevActiveIndex, remainingTabs.length - 1))];
          } else {
            nextActive = remainingTabs.find((t) => t.id === previousActiveId);
          }
        }

        if (nextActive && nextActive.id !== previousActiveId) {
          tabToActivate = nextActive;
        }

        return remainingTabs;
      });

      if (tabToActivate) {
        activateTab(tabToActivate);
      }
    },
    [
      cleanupSingleTabResources,
      setTabs,
      createAndActivateFreshTab,
      activeTabIdRef,
      activateTab,
    ]
  );

  const closeOtherTabs = useCallback(
    (targetTabId: string) => {
      const otherIds = tabsRef.current.filter((t) => t.id !== targetTabId).map((t) => t.id);
      closeTabsBatch(otherIds, targetTabId);
    },
    [closeTabsBatch, tabsRef]
  );

  const closeTabsToLeft = useCallback(
    (targetTabId: string) => {
      const idx = tabsRef.current.findIndex((t) => t.id === targetTabId);
      if (idx <= 0) return;
      const leftIds = tabsRef.current.slice(0, idx).map((t) => t.id);
      closeTabsBatch(leftIds, targetTabId);
    },
    [closeTabsBatch, tabsRef]
  );

  const closeTabsToRight = useCallback(
    (targetTabId: string) => {
      const idx = tabsRef.current.findIndex((t) => t.id === targetTabId);
      if (idx < 0 || idx >= tabsRef.current.length - 1) return;
      const rightIds = tabsRef.current.slice(idx + 1).map((t) => t.id);
      closeTabsBatch(rightIds, targetTabId);
    },
    [closeTabsBatch, tabsRef]
  );

  const closeAllTabs = useCallback(() => {
    const allIds = tabsRef.current.map((t) => t.id);
    closeTabsBatch(allIds);
  }, [closeTabsBatch, tabsRef]);

  useEffect(() => {
    closeTabRef.current = closeTab;
  }, [closeTab, closeTabRef]);

  const forkTab = useCallback(
    (tab: SessionTabData) => {
      if (!tab.sessionId) return;
      sendHostCommand(tab.id, 'session.fork', {
        sourceTabId: tab.id,
        targetTabId: createTabId(),
      });
    },
    []
  );

  useEffect(() => {
    registerHostEvents({ 'tab.create.requested': createTab });
  }, [createTab]);

  return {
    createTab,
    closeTab,
    forkTab,
    closeOtherTabs,
    closeTabsToLeft,
    closeTabsToRight,
    closeAllTabs,
  };
}
