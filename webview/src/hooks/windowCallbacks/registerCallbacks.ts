/**
 * registerCallbacks.ts
 *
 * Single entry point that mounts all window bridge callbacks.  Called once
 * inside useWindowCallbacks' useEffect.  Receives the full options bag from
 * the hook rather than individual parameters to keep the call-site tidy.
 *
 * Pure functions have been extracted to messageSync.ts / sessionTransition.ts /
 * settingsBootstrap.ts; callback groups are further split into dedicated
 * sub-modules under registerCallbacks/ for easier navigation and maintenance.
 */

import type { MutableRefObject } from 'react';
import type { UseWindowCallbacksOptions } from '../useWindowCallbacks';
import { cardDebugLog } from '../../utils/bridge';
import { isTaskEventForSession, parseSubagentStatusEvent, parseTaskNotification } from '../../utils/taskEventParser';
import { deepEqual } from '../../utils/deepEqual';
import { todoListFromPayload } from '../../utils/todoShared';
import { getTabStore } from '../../store/tabStore';
import type { SubagentHistoryResponse } from '../../types/subagent';
import type { TaskEvent } from '../../types';
import {
  setupSlashCommandsCallback,
  resetSlashCommandsState,
  resetFileReferenceState,
  setupDollarCommandsCallback,
  resetDollarCommandsState,
} from '../../components/ChatInputBox/providers';
import { buildResetTransientUiState } from './resetTransientState';
import { startModeRequest } from './settingsBootstrap';
import { registerMessageCallbacks } from './registerCallbacks/messageCallbacks';
import { registerTranscriptCallbacks } from './registerCallbacks/transcriptCallbacks';
import { registerStreamingCallbacks } from './registerCallbacks/streamingCallbacks';
import { registerSessionCallbacks } from './registerCallbacks/sessionCallbacks';
import { registerUsageModeCallbacks } from './registerCallbacks/usageModeCallbacks';
import { registerPermissionCallbacks } from './registerCallbacks/permissionCallbacks';
import { registerAgentAndSelectionCallbacks } from './registerCallbacks/agentCallbacks';
import { registerQueueCallbacks } from './registerCallbacks/queueCallbacks';
import { registerHistoryCallbacks } from './registerCallbacks/historyCallbacks';

function areSubagentMessagesEquivalent(previousMessages: unknown[] | undefined, nextMessages: unknown[] | undefined): boolean {
  if (previousMessages === nextMessages) return true;
  return deepEqual(previousMessages, nextMessages);
}

/**
 * 把一条子代理 transcript 并进 map。
 *
 * 结构相同的快照直接跳过 —— 每 2 秒一次的轮询会反复回推同样的内容，
 * 不去重就会级联重渲染并让滚动位置跳动。超限时丢掉最旧的条目。
 */
function applySubagentHistoryEntry(
  prev: Record<string, SubagentHistoryResponse>,
  result: unknown,
  key: string,
  maxEntries: number,
): Record<string, SubagentHistoryResponse> {
  const entry = result as SubagentHistoryResponse;
  const existing = prev[key];
  if (existing && existing.success === entry.success
    && existing.completed === entry.completed
    && existing.status === entry.status
    && existing.error === entry.error
    && existing.sessionId === entry.sessionId
    && existing.provider === entry.provider
    && existing.toolUseId === entry.toolUseId
    && existing.agentId === entry.agentId
    && existing.agentPath === entry.agentPath
    && areSubagentMessagesEquivalent(existing.messages, entry.messages)) {
    return prev;
  }
  const next: Record<string, SubagentHistoryResponse> = { ...prev, [key]: entry };
  if (Object.keys(next).length <= maxEntries) {
    return next;
  }
  // 超限：丢掉最旧的条目（先重建为删除序，再保留最近 N 条）。
  const oldestFirst = Object.keys(next).filter((k) => k !== key);
  const keep = new Set([...oldestFirst.slice(oldestFirst.length - (maxEntries - 1)), key]);
  for (const k of Object.keys(next)) {
    if (!keep.has(k)) delete next[k];
  }
  return next;
}

const pendingSubagentHistoryChunks = new Map<string, string[]>();
const MAX_PENDING_SUBAGENT_HISTORY_TRANSFERS = 16;

function appendSubagentHistoryChunk(transferId: string, chunk: string, isFinal: string | boolean): void {
  if (!transferId) return;
  const chunks = pendingSubagentHistoryChunks.get(transferId) ?? [];
  chunks.push(chunk);
  if (isFinal === true || isFinal === 'true') {
    pendingSubagentHistoryChunks.delete(transferId);
    window.onSubagentHistoryLoaded?.(chunks.join(''));
    return;
  }
  if (pendingSubagentHistoryChunks.size >= MAX_PENDING_SUBAGENT_HISTORY_TRANSFERS) {
    const oldestTransferId = pendingSubagentHistoryChunks.keys().next().value;
    if (oldestTransferId) pendingSubagentHistoryChunks.delete(oldestTransferId);
  }
  pendingSubagentHistoryChunks.set(transferId, chunks);
}

/**
 * Replace the active tab's task list from a legacy (tab-less) todo event.
 *
 * <p>Tab-scoped todo updates no longer travel through this path: the host
 * stamps the owning tab and `todos.updated` writes that tab directly. This
 * entry point exists only for a publisher that names no tab, whose only
 * meaningful target is the view the user is looking at.</p>
 */
function applyLegacyTodos(raw: string): void {
  const todos = todoListFromPayload(raw);
  if (todos === null) {
    cardDebugLog('[onTodoUpdated] legacy payload is not a task list, dropped');
    return;
  }
  cardDebugLog('[onTodoUpdated] legacy update, todos:', todos.length);
  getTabStore().updateActiveTab((tab) => ({ ...tab, sseTodos: todos }));
}

export function registerWindowCallbacks(
  options: UseWindowCallbacksOptions,
  tRef: MutableRefObject<UseWindowCallbacksOptions['t']>,
  requestHistoryRenderCommit: (refreshEpoch: number) => void,
): void {
  // -------------------------------------------------------------------------
  // Session transition helpers
  // -------------------------------------------------------------------------

  const resetTransientUiState = buildResetTransientUiState({
    clearToasts: options.clearToasts,
    setStatus: options.setStatus,
    setLoading: options.setLoading,
    setLoadingStartTime: options.setLoadingStartTime,
    setIsThinking: options.setIsThinking,
    setStreamingActive: options.setStreamingActive,
    isStreamingRef: options.isStreamingRef,
    useBackendStreamingRenderRef: options.useBackendStreamingRenderRef,
    streamingMessageIndexRef: options.streamingMessageIndexRef,
    streamingContentRef: options.streamingContentRef,
    streamingThinkingRef: options.streamingThinkingRef,
    autoExpandedThinkingKeysRef: options.autoExpandedThinkingKeysRef,
    contentUpdateTimeoutRef: options.contentUpdateTimeoutRef,
    thinkingUpdateTimeoutRef: options.thinkingUpdateTimeoutRef,
    streamingTurnIdRef: options.streamingTurnIdRef,
  });

  // Expose as single entry point for session transition cleanup.
  // beginSessionTransition (useSessionManagement) calls this to synchronously
  // clear both React state AND internal refs in one shot.
  window.__resetTransientUiState = resetTransientUiState;

  // =========================================================================
  // Register callback groups
  // =========================================================================

  registerMessageCallbacks(options, resetTransientUiState, requestHistoryRenderCommit);
  registerTranscriptCallbacks();
  registerStreamingCallbacks(options);
  registerSessionCallbacks(options, tRef);
  registerUsageModeCallbacks(options);
  registerPermissionCallbacks(options);
  registerAgentAndSelectionCallbacks(options);
  registerQueueCallbacks(options);
  registerHistoryCallbacks(options);

  window.onSubagentHistoryChunk = appendSubagentHistoryChunk;

  window.onSubagentHistoryLoaded = (json: string) => {
    // 子代理 transcript 上限：Record 按插入序保留最近 MAX_SUBAGENT_HISTORIES
    // 条。每条持有完整子代理消息数组，agent 重度会话里无界累积会把渲染进程
    // 内存拖高；被裁掉的条目可由用户重新展开该 Agent 行（触发重新拉取）。
    const MAX_SUBAGENT_HISTORIES = 50;
    try {
      if (!options.setSubagentHistories) return;
      const result = JSON.parse(json);
      const key = result.toolUseId || result.agentId;
      if (!key) return;
      options.setSubagentHistories((prev) =>
        applySubagentHistoryEntry(prev, result, key, MAX_SUBAGENT_HISTORIES));
    } catch {
      // Ignore malformed callback payloads; the request can be retried by reopening the Agent row.
    }
  };

  // task_* SDK system events signal the lifecycle of a background Agent
  // (Agent/Task tool invoked with run_in_background:true). Only
  // task_notification carries a terminal status; task_started / task_progress
  // merely announce progress and must not flip the running state. Without
  // this, the StatusPanel cannot tell a launched async agent from a finished
  // one, and the completion summary never surfaces.
  //
  // 跨会话安全：
  //   1. 宿主（SessionCallbackAdapter.onTaskEvent）会把会话 id 写进载荷；
  //      这里按它丢弃别的 tab 的事件 —— 多 tab 后一个 webview 只有一份面板状态，
  //      不筛就会把后台 tab 的子代理完成通知写进当前 tab 的列表。
  //   2. beginSessionTransition（useSessionManagement）切会话时清空 taskEvents。
  //   3. tool_use_id 全局唯一，迟到的同会话事件只会更新它自己的条目。
  // Single writer for the tab's TaskEventMap. Both transports end here so the
  // subagent list and the inline Agent cards can never disagree on a run's
  // state: core's engine-neutral `subagent.status` (opencode v1 `task` / v2
  // `subagent`, inline and background) and the legacy Claude-shaped
  // `task.event`.
  const applyTaskEvent = (taskEvent: TaskEvent) => {
    if (!options.setTaskEvents) return;
    const { toolUseId } = taskEvent;
    options.setTaskEvents((prev) => {
      const existing = prev[toolUseId];
      // Dedup: skip the state update when no observable field changed. Include
      // agentId/outputFilePath so a follow-up event that adds the sidechain
      // transcript path still lands (task_notification is terminal, but a
      // late output_file attachment would otherwise be swallowed).
      if (existing
        && existing.status === taskEvent.status
        && existing.summary === taskEvent.summary
        && existing.totalTokens === taskEvent.totalTokens
        && existing.totalToolUseCount === taskEvent.totalToolUseCount
        && existing.totalDurationMs === taskEvent.totalDurationMs
        && existing.agentId === taskEvent.agentId
        && existing.outputFilePath === taskEvent.outputFilePath) {
        return prev;
      }
      return { ...prev, [toolUseId]: taskEvent };
    });
  };

  window.onTaskEvent = (eventJson: string) => {
    try {
      const parsed = JSON.parse(eventJson) as unknown;
      if (!isTaskEventForSession(parsed, options.currentSessionIdRef.current)) {
        return;
      }
      const taskEvent = parseTaskNotification(parsed);
      if (taskEvent) applyTaskEvent(taskEvent);
    } catch {
      // Ignore malformed task event payloads. A task_notification is terminal,
      // so a dropped event is not retried - but a later task_progress /
      // task_notification for the same tool_use_id will still land and update
      // the entry, so the subagent list is not permanently stuck.
    }
  };

  // Canonical terminal state for a subagent run, pushed by core. In the tabbed
  // path `streamingCallbacks` routes it by envelope; this window callback is the
  // legacy/no-tab fallback of SessionCallbackAdapter.emit. The payload carries
  // the parent session, so a delayed event can never land on another session.
  window.onSubagentStatus = (eventJson: string) => {
    try {
      const parsed = JSON.parse(eventJson) as Record<string, unknown>;
      const parentSessionId = typeof parsed.parentSessionId === 'string'
        ? parsed.parentSessionId
        : '';
      if (parentSessionId && parentSessionId !== options.currentSessionIdRef.current) {
        return;
      }
      const taskEvent = parseSubagentStatusEvent(parsed);
      if (taskEvent) applyTaskEvent(taskEvent);
    } catch {
      // Ignore malformed status payloads; the parent tool result remains the
      // replay/bootstrap source for the card.
    }
  };

  // Legacy todo entry (no tab id): only the view on screen can be the target.
  // Tab-scoped updates never come through here — the host names the tab and
  // `todos.updated` writes that tab, so the webview never reverse-looks-up a
  // session to guess an owner.
  window.onTodoUpdated = (payload: string) => {
    applyLegacyTodos(payload);
  };

  // =========================================================================
  // Slash Commands Setup
  // =========================================================================

  resetSlashCommandsState();
  resetDollarCommandsState();
  resetFileReferenceState();
  setupSlashCommandsCallback();
  setupDollarCommandsCallback();

  // =========================================================================
  // Request Initial States
  // =========================================================================

  startModeRequest();
}
