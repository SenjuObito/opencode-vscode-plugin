import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { useTabBarState, type UseTabBarStateOptions } from './useTabBarState';
import { getTabStore, resetTabStore } from '../../store/tabStore';
import { TabDraftStore } from '../../store/tabDraftStore';

const t = ((key: string) => key) as unknown as TFunction;

function options(overrides: Record<string, unknown> = {}): UseTabBarStateOptions {
  return {
    currentSessionId: null,
    sessionTitle: '新会话',
    setCustomSessionTitle: vi.fn(),
    updateHistoryTitle: vi.fn(),
    permissionMode: 'default',
    selectedModel: 'provider/model-a',
    reasoningEffort: 'default',
    usagePercentage: 0,
    usageUsedTokens: 0,
    usageMaxTokens: 100,
    isShared: false,
    defaultAutoOpenFileEnabled: false,
    deleteTabRuntime: vi.fn(),
    t,
    draftStore: new TabDraftStore(),
    ...overrides,
  } as UseTabBarStateOptions;
}

beforeEach(() => {
  resetTabStore();
});

describe('useTabBarState', () => {
  it('does not write a new tab list when only derived fields change', () => {
    const tabStore = getTabStore();
    let overrides: Record<string, unknown> = { filteredFileChanges: [] };
    const { rerender } = renderHook(() => useTabBarState(options(overrides)));

    const settled = tabStore.getTabs();

    overrides = {
      filteredFileChanges: [{ filePath: '/a', changeType: 'modified' }],
      taskEvents: { task: { status: 'running' } },
      contextInfo: { cwd: '/x' },
    };
    rerender();

    expect(tabStore.getTabs()).toBe(settled);
  });

  it('still mirrors view-owned choices onto the active tab', () => {
    const tabStore = getTabStore();
    let overrides: Record<string, unknown> = { selectedModel: 'provider/model-a' };
    const { rerender } = renderHook(() => useTabBarState(options(overrides)));

    overrides = { selectedModel: 'provider/model-b' };
    rerender();

    expect(tabStore.getActiveTab().selectedModel).toBe('provider/model-b');
  });
});
