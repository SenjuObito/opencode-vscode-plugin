import { useState, useCallback, useMemo, memo, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import type { ClaudeMessage, ClaudeContentBlock, ToolResultBlock } from '../../types';

import MarkdownBlock from '../MarkdownBlock';
import { ProviderNotConfiguredCard, isProviderNotConfiguredError } from './ProviderNotConfiguredCard';
import { ErrorDiagnosticCard } from './ErrorDiagnosticCard';
import { matchErrorPattern } from '../../utils/errorMatcher';
import {
  EditToolBlock,
  ReadToolBlock,
  ReadToolGroupBlock,
  BashToolBlock,
  BashToolGroupBlock,
  SearchToolGroupBlock,
  AgentGroupBlock,
} from '../toolBlocks';
import { ContentBlockRenderer } from './ContentBlockRenderer';
import { formatTime } from '../../utils/helpers';
import { copyToClipboard } from '../../utils/copyUtils';
import { quoteToChatInput } from '../../utils/quoteUtils';
import { READ_TOOL_NAMES, EDIT_TOOL_NAMES, BASH_TOOL_NAMES, SEARCH_TOOL_NAMES, AGENT_TOOL_NAMES, isToolName, isNonRenderedToolUse } from '../../utils/toolConstants';

export interface MessageItemProps {
  message: ClaudeMessage;
  messageIndex: number;
  messageKey: string;
  isLast: boolean;
  streamingActive: boolean;
  loading?: boolean;
  isThinking: boolean;
  t: TFunction;
  getMessageText: (message: ClaudeMessage) => string;
  getContentBlocks: (message: ClaudeMessage) => ClaudeContentBlock[];
  findToolResult: (toolId: string | undefined, messageIndex: number) => ToolResultBlock | null | undefined;
  extractMarkdownContent: (message: ClaudeMessage) => string;
  onNodeRef?: (id: string, node: HTMLDivElement | null) => void;
  onNavigateToProviderSettings?: () => void;
  toolResultSignature?: string;
  /** Current active provider id (e.g. 'claude', 'codex'); drives the streaming-connect label. */
  currentProvider?: string;
  /** Show opt-in detailed footer extras such as turn cost and cache-hit ratio. */
  detailedOutputEnabled?: boolean;
  /** Whether this is the latest user message */
  isLatestUserMessage?: boolean;
  /** Callback to undo this message */
  onUndo?: (message: ClaudeMessage) => void;
  /** Callback to fork from this message */
  onFork?: (message: ClaudeMessage) => void;
  /** Whether forking is currently disabled (session busy). */
  forkDisabled?: boolean;
}

/** Map provider id to a human-readable label used in UI text. */
function getProviderDisplayName(providerId?: string): string {
  if (providerId === 'opencode') return 'OpenCode';
  if (providerId) return providerId.charAt(0).toUpperCase() + providerId.slice(1);
  return 'OpenCode';
}

type GroupedBlock =
  | { type: 'single'; block: ClaudeContentBlock; originalIndex: number }
  | { type: 'read_group'; blocks: ClaudeContentBlock[]; startIndex: number }
  | { type: 'edit_group'; blocks: ClaudeContentBlock[]; startIndex: number }
  | { type: 'bash_group'; blocks: ClaudeContentBlock[]; startIndex: number }
  | { type: 'search_group'; blocks: ClaudeContentBlock[]; startIndex: number }
  | { type: 'agent_group'; agentBlock: ClaudeContentBlock; followingBlocks: ClaudeContentBlock[]; startIndex: number };

/** Shared copy icon (linear SVG) used by both user and assistant message copy buttons */
const CopyIcon = () => (
  <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

interface CopyButtonProps {
  className?: string;
  isCopied: boolean;
  onClick: () => void;
  copyLabel: string;
  copySuccessText: string;
}

const CopyButton = memo(function CopyButton({
  className,
  isCopied,
  onClick,
  copyLabel,
  copySuccessText,
}: CopyButtonProps) {
  return (
    <button
      type="button"
      className={`message-copy-btn${className ? ` ${className}` : ''} ${isCopied ? 'copied' : ''}`}
      onClick={onClick}
      data-tooltip={copyLabel}
      aria-label={copyLabel}
    >
      <span className="copy-icon">
        <CopyIcon />
      </span>
      <span className="copy-tooltip">{copySuccessText}</span>
    </button>
  );
});

/** Quote icon (linear SVG) used by the message quote button */
const QuoteIcon = () => (
  <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z" />
    <path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z" />
  </svg>
);

interface QuoteButtonProps {
  className?: string;
  isQuoted: boolean;
  onClick: () => void;
  quoteLabel: string;
  quoteSuccessText: string;
}

const QuoteButton = memo(function QuoteButton({
  className,
  isQuoted,
  onClick,
  quoteLabel,
  quoteSuccessText,
}: QuoteButtonProps) {
  return (
    <button
      type="button"
      className={`message-copy-btn message-quote-btn${className ? ` ${className}` : ''} ${isQuoted ? 'copied' : ''}`}
      onClick={onClick}
      data-tooltip={quoteLabel}
      aria-label={quoteLabel}
    >
      <span className="copy-icon">
        <QuoteIcon />
      </span>
      <span className="copy-tooltip">{quoteSuccessText}</span>
    </button>
  );
});

interface IconActionButtonProps {
  className?: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}

/**
 * 用户消息气泡上的通用图标按钮。
 *
 * 与 CopyButton / QuoteButton 共用 `message-copy-btn` 的视觉样式。此前 undo /
 * fork 走 `message-action-btn`（codicon 字体图标、hover 时背景与边框变化），
 * 与同排的 quoter / copy（SVG 图标、hover 仅变透明度）不是一套外观，
 * 四个按钮看起来像是两种控件。
 */
const IconActionButton = memo(function IconActionButton({
  className,
  label,
  onClick,
  disabled,
  children,
}: IconActionButtonProps) {
  return (
    <button
      type="button"
      className={`message-copy-btn${className ? ` ${className}` : ''}`}
      onClick={onClick}
      disabled={disabled}
      data-tooltip={label}
      aria-label={label}
    >
      <span className="copy-icon">
        {children}
      </span>
    </button>
  );
});

function formatDurationMs(durationMs: number): string {
  const seconds = Math.max(0, Math.floor(durationMs / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
  }
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

interface TokenUsageInfo {
  /** Total input-side tokens for the turn (non-cache input + cache write + cache read). */
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  nonCacheInputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  costUsd?: number;
}

/**
 * Extract whole-turn token usage from a message's raw JSON.
 * Robustly parses both OpenCode native tokens and normalized turnUsage schemas.
 */
function extractTokenUsage(raw: ClaudeMessage['raw']): TokenUsageInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const rawMsg = (r.message && typeof r.message === 'object' ? r.message : {}) as Record<string, unknown>;
  const usageSrc = (r.turnUsage ?? r.tokens ?? rawMsg.usage ?? r.usage) as Record<string, unknown> | undefined;
  if (!usageSrc || typeof usageSrc !== 'object') return null;

  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const cache = (usageSrc.cache && typeof usageSrc.cache === 'object' ? usageSrc.cache : {}) as Record<string, unknown>;

  const cacheRead = num(usageSrc.cache_read_input_tokens ?? usageSrc.cache_read ?? cache.read);
  const cacheCreation = num(usageSrc.cache_creation_input_tokens ?? usageSrc.cache_creation ?? cache.write);
  const reasoning = num(usageSrc.reasoning_tokens ?? usageSrc.reasoning);

  const rawInput = num(usageSrc.input_tokens ?? usageSrc.input);
  const rawOutput = num(usageSrc.output_tokens ?? usageSrc.output);
  const totalTokens = num(usageSrc.total_tokens ?? usageSrc.total);

  let inputTokens = rawInput;
  let nonCacheInputTokens = rawInput;

  if (rawInput > 0) {
    if (totalTokens > 0) {
      if (Math.abs(totalTokens - (rawInput + rawOutput)) <= 1) {
        inputTokens = rawInput;
        nonCacheInputTokens = Math.max(0, rawInput - cacheRead - cacheCreation);
      } else if (Math.abs(totalTokens - (rawInput + cacheRead + cacheCreation + rawOutput)) <= 1) {
        inputTokens = rawInput + cacheRead + cacheCreation;
        nonCacheInputTokens = rawInput;
      }
    } else {
      if (usageSrc.tokens || usageSrc.input !== undefined) {
        inputTokens = rawInput >= cacheRead + cacheCreation ? rawInput : rawInput + cacheRead + cacheCreation;
        nonCacheInputTokens = Math.max(0, inputTokens - cacheRead - cacheCreation);
      } else {
        inputTokens = rawInput + cacheRead + cacheCreation;
        nonCacheInputTokens = rawInput;
      }
    }
  }

  const outputTokens = rawOutput > 0 ? rawOutput : reasoning;

  if (inputTokens === 0 && outputTokens === 0 && cacheRead === 0 && reasoning === 0) {
    return null;
  }

  const rawCost = r.turnCostUsd ?? r.cost ?? usageSrc.cost ?? usageSrc.total_cost;
  const costUsd = typeof rawCost === 'number' && Number.isFinite(rawCost) && rawCost > 0 ? rawCost : undefined;

  return {
    inputTokens,
    outputTokens,
    reasoningTokens: reasoning,
    nonCacheInputTokens,
    cacheCreationTokens: cacheCreation,
    cacheReadTokens: cacheRead,
    ...(costUsd !== undefined ? { costUsd } : {}),
  };
}

/** Format a token count for compact display (e.g., 1234 → "1.2K"). */
function formatTokenCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K`;
  return String(count);
}

function formatUsdCost(cost: number): string {
  if (cost > 0 && cost < 0.0001) return '<$0.0001';
  if (cost < 0.01) return `$${cost.toFixed(4)}`;
  if (cost < 1) return `$${cost.toFixed(3)}`;
  return `$${cost.toFixed(2)}`;
}

function formatCacheHitRatio(tokenInfo: TokenUsageInfo): string | null {
  if (tokenInfo.cacheReadTokens <= 0 || tokenInfo.inputTokens <= 0) return null;
  const ratio = Math.min(100, Math.max(1, Math.round((tokenInfo.cacheReadTokens / tokenInfo.inputTokens) * 100)));
  return `${ratio}%`;
}

function isToolBlockOfType(block: ClaudeContentBlock, toolNames: Set<string>): boolean {
  return block.type === 'tool_use' && isToolName(block.name, toolNames);
}

// Groups consecutive content blocks for rendering. Agent groups absorb the
// tool_use blocks that follow them using a purely structural rule (see the
// forEach below), so live streaming and history reload yield identical groups.
// Exported for unit testing.
export function groupBlocks(blocks: ClaudeContentBlock[]): GroupedBlock[] {
  const groupedBlocks: GroupedBlock[] = [];
  let currentReadGroup: ClaudeContentBlock[] = [];
  let readGroupStartIndex = -1;
  let currentEditGroup: ClaudeContentBlock[] = [];
  let editGroupStartIndex = -1;
  let currentBashGroup: ClaudeContentBlock[] = [];
  let bashGroupStartIndex = -1;
  let currentSearchGroup: ClaudeContentBlock[] = [];
  let searchGroupStartIndex = -1;
  let currentAgentBlock: ClaudeContentBlock | null = null;
  let agentFollowingText: ClaudeContentBlock[] = [];
  let agentGroupStartIndex = -1;

  const flushReadGroup = () => {
    if (currentReadGroup.length > 0) {
      groupedBlocks.push({
        type: 'read_group',
        blocks: [...currentReadGroup],
        startIndex: readGroupStartIndex,
      });
      currentReadGroup = [];
      readGroupStartIndex = -1;
    }
  };

  const flushEditGroup = () => {
    if (currentEditGroup.length > 0) {
      groupedBlocks.push({
        type: 'edit_group',
        blocks: [...currentEditGroup],
        startIndex: editGroupStartIndex,
      });
      currentEditGroup = [];
      editGroupStartIndex = -1;
    }
  };

  const flushBashGroup = () => {
    if (currentBashGroup.length > 0) {
      groupedBlocks.push({
        type: 'bash_group',
        blocks: [...currentBashGroup],
        startIndex: bashGroupStartIndex,
      });
      currentBashGroup = [];
      bashGroupStartIndex = -1;
    }
  };

  const flushSearchGroup = () => {
    if (currentSearchGroup.length > 0) {
      groupedBlocks.push({
        type: 'search_group',
        blocks: [...currentSearchGroup],
        startIndex: searchGroupStartIndex,
      });
      currentSearchGroup = [];
      searchGroupStartIndex = -1;
    }
  };

  const flushAgentGroup = () => {
    if (currentAgentBlock) {
      groupedBlocks.push({
        type: 'agent_group',
        agentBlock: currentAgentBlock,
        followingBlocks: [...agentFollowingText],
        startIndex: agentGroupStartIndex,
      });
      currentAgentBlock = null;
      agentFollowingText = [];
      agentGroupStartIndex = -1;
    }
  };

  blocks.forEach((block, idx) => {
    // While inside an agent group, absorb subsequent tool_use blocks until a
    // structural boundary: the next agent tool, a non-tool block (text/thinking),
    // or the end of the message. Keeping this purely structural guarantees that
    // live streaming and history reload produce identical groups — the previous
    // streaming-only "frozen count" could not be reconstructed from a snapshot,
    // so reloaded agent groups dropped all their absorbed children.
    if (currentAgentBlock) {
      if (isToolBlockOfType(block, AGENT_TOOL_NAMES)) {
        // Next agent tool — close this group and open a new one below.
        flushAgentGroup();
      } else if (block.type === 'tool_use') {
        // Absorb the following tool_use into the running agent group.
        agentFollowingText.push(block);
        return;
      } else {
        // Non-tool block (text/thinking/...) ends the group; process it normally.
        flushAgentGroup();
      }
    }

    if (isToolBlockOfType(block, AGENT_TOOL_NAMES)) {
      flushReadGroup();
      flushEditGroup();
      flushBashGroup();
      flushSearchGroup();
      currentAgentBlock = block;
      agentGroupStartIndex = idx;
    } else if (isToolBlockOfType(block, READ_TOOL_NAMES)) {
      flushEditGroup();
      flushBashGroup();
      flushSearchGroup();
      if (currentReadGroup.length === 0) {
        readGroupStartIndex = idx;
      }
      currentReadGroup.push(block);
    } else if (isToolBlockOfType(block, EDIT_TOOL_NAMES)) {
      flushReadGroup();
      flushBashGroup();
      flushSearchGroup();
      if (currentEditGroup.length === 0) {
        editGroupStartIndex = idx;
      }
      currentEditGroup.push(block);
    } else if (isToolBlockOfType(block, BASH_TOOL_NAMES)) {
      flushReadGroup();
      flushEditGroup();
      flushSearchGroup();
      if (currentBashGroup.length === 0) {
        bashGroupStartIndex = idx;
      }
      currentBashGroup.push(block);
    } else if (isToolBlockOfType(block, SEARCH_TOOL_NAMES)) {
      flushReadGroup();
      flushEditGroup();
      flushBashGroup();
      if (currentSearchGroup.length === 0) {
        searchGroupStartIndex = idx;
      }
      currentSearchGroup.push(block);
    } else {
      flushReadGroup();
      flushEditGroup();
      flushBashGroup();
      flushSearchGroup();
      groupedBlocks.push({ type: 'single', block, originalIndex: idx });
    }
  });

  flushAgentGroup();
  flushReadGroup();
  flushEditGroup();
  flushBashGroup();
  flushSearchGroup();

  return groupedBlocks;
}

export const MessageItem = memo(function MessageItem({
  message,
  messageIndex,
  messageKey,
  isLast,
  streamingActive,
  loading,
  isThinking,
  t,
  getMessageText,
  getContentBlocks,
  findToolResult,
  extractMarkdownContent,
  onNodeRef,
  onNavigateToProviderSettings,
  toolResultSignature: _toolResultSignature,
  currentProvider,
  detailedOutputEnabled = false,
  isLatestUserMessage = false,
  onUndo,
  onFork,
  forkDisabled = false,
}: MessageItemProps): React.ReactElement {
  const [copiedMessageIndex, setCopiedMessageIndex] = useState<number | null>(null);
  const [quotedMessageIndex, setQuotedMessageIndex] = useState<number | null>(null);
  const [showStreamingConnectHint, setShowStreamingConnectHint] = useState(false);

  // Track timeout to properly cleanup on unmount
  const copyTimeoutRef = useRef<number | null>(null);
  const quoteTimeoutRef = useRef<number | null>(null);

  // Manage thinking expansion state locally to avoid prop drilling and unnecessary re-renders
  const [expandedThinking, setExpandedThinking] = useState<Record<number, boolean>>({});
  const toggleThinking = useCallback((blockIndex: number) => {
    setExpandedThinking((prev) => ({
      ...prev,
      [blockIndex]: !prev[blockIndex],
    }));
  }, []);

  const isThinkingExpanded = useCallback(
    (blockIndex: number) => Boolean(expandedThinking[blockIndex]),
    [expandedThinking]
  );

  const isLastAssistantMessage = message.type === 'assistant' && isLast;
  const isMessageStreaming = streamingActive && isLastAssistantMessage;
  const isTurnActive = isLastAssistantMessage && (Boolean(loading) || streamingActive);
  // The record ledger owns the turn terminal: while a turn is open the host
  // keeps its assistant rows streaming, so `message.isStreaming` is already the
  // authoritative hide signal. A background stream must not hide the duration
  // of an already completed row.
  const isAssistantStreamingForFooter = isMessageStreaming && message.isStreaming !== false;
  const isAssistantTurnActiveForFooter = isTurnActive && message.isStreaming !== false;

  // Cache markdown content extraction for better performance
  const markdownContent = useMemo(() => {
    // Only extract for user and assistant messages that need copy functionality
    if (message.type === 'user' || message.type === 'assistant') {
      return extractMarkdownContent(message);
    }
    return '';
  }, [message, extractMarkdownContent]);
  const hasCopyableText = markdownContent.trim().length > 0;

  const handleCopyMessage = useCallback(async () => {
    // Prevent copying if message is empty or already in "copied" state
    if (!hasCopyableText || copiedMessageIndex === messageIndex) return;

    const success = await copyToClipboard(markdownContent);
    if (success) {
      setCopiedMessageIndex(messageIndex);

      // Clear any existing timeout before setting new one
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }

      // Set new timeout and store ID for cleanup
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopiedMessageIndex(null);
        copyTimeoutRef.current = null;
      }, 1500);
    }
  }, [hasCopyableText, markdownContent, messageIndex, copiedMessageIndex]);

  const handleQuoteMessage = useCallback(() => {
    if (!hasCopyableText) return;
    if (!quoteToChatInput(markdownContent)) return;
    setQuotedMessageIndex(messageIndex);
    if (quoteTimeoutRef.current !== null) {
      window.clearTimeout(quoteTimeoutRef.current);
    }
    quoteTimeoutRef.current = window.setTimeout(() => {
      setQuotedMessageIndex(null);
      quoteTimeoutRef.current = null;
    }, 1500);
  }, [hasCopyableText, markdownContent, messageIndex]);

  // Cleanup timeout on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = null;
      }
      if (quoteTimeoutRef.current !== null) {
        window.clearTimeout(quoteTimeoutRef.current);
        quoteTimeoutRef.current = null;
      }
    };
  }, []);

  // Memoize blocks and grouped blocks to avoid recalculation on every render
  const blocks = useMemo(() => getContentBlocks(message), [message, getContentBlocks]);
  // Tool calls that render nothing (TodoWrite, TaskCreate, ...) still live in
  // `blocks`, so their arrival re-rendered the message and - worse - flipped
  // the streaming thinking block's last-block status, which switched its
  // MarkdownBlock between the streaming and full-pipeline renderers (they
  // differ in height on single-newline content) and made the thinking block
  // visibly collapse then re-expand. Filter them out of the rendered list so
  // non-rendered tools never disturb the message list. `blocks` is kept whole
  // for the empty-placeholder check below, since a message carrying only a
  // non-rendered tool is not an empty streaming placeholder.
  const renderedBlocks = useMemo(
    () => blocks.filter((block) => !isNonRenderedToolUse(block, isMessageStreaming)),
    [blocks, isMessageStreaming],
  );
  const isEmptyStreamingPlaceholder =
    message.type === 'assistant' &&
    isMessageStreaming &&
    blocks.length === 0 &&
    !(message.content && message.content.trim().length > 0);

  useEffect(() => {
    if (!isEmptyStreamingPlaceholder) {
      setShowStreamingConnectHint(false);
      return;
    }
    const timer = window.setTimeout(() => setShowStreamingConnectHint(true), 350);
    return () => window.clearTimeout(timer);
  }, [isEmptyStreamingPlaceholder]);

  // Thinking blocks stay collapsed by default; users can click any block to expand.

  const groupedBlocks = useMemo(() => groupBlocks(renderedBlocks), [renderedBlocks]);

  // Register user message DOM node for anchor navigation
  // Must be called before any early returns to satisfy React hooks rules
  const anchorRefCallback = useCallback((node: HTMLDivElement | null) => {
    if (message.type === 'user' && onNodeRef) {
      onNodeRef(messageKey, node);
    }
  }, [message.type, messageKey, onNodeRef]);

  const isProviderNotConfigured = message.type === 'error' && isProviderNotConfiguredError(getMessageText(message));
  const errorDiagnosticPattern = useMemo(
    () => (message.type === 'error' && !isProviderNotConfigured
      ? matchErrorPattern(getMessageText(message))
      : null),
    [message, isProviderNotConfigured, getMessageText]
  );

  const renderGroupedBlocks = () => {
    if (message.type === 'error') {
      if (isProviderNotConfigured) {
        return (
          <ProviderNotConfiguredCard
            t={t}
            onNavigateToSettings={onNavigateToProviderSettings}
          />
        );
      }
      return (
        <>
          <MarkdownBlock content={getMessageText(message)} />
          {/* `bar` patterns are surfaced by StatusNoticeBar above the composer
              instead of an inline card: they carry no solution steps, and a
              persistent actionable notice belongs next to the input. The raw
              error text above is kept so the transcript stays self-contained. */}
          {errorDiagnosticPattern && errorDiagnosticPattern.presentation !== 'bar' && (
            <ErrorDiagnosticCard
              t={t}
              pattern={errorDiagnosticPattern}
            />
          )}
        </>
      );
    }

    if (isEmptyStreamingPlaceholder) {
      return (
        <div className="streaming-connect-status">
          <span className="streaming-connect-text">
            {t('chat.streamingConnected', { provider: getProviderDisplayName(currentProvider) })}
          </span>
        </div>
      );
    }

    const renderGroup = (grouped: GroupedBlock): React.ReactNode => {
      if (grouped.type === 'read_group') {
        const readItems = grouped.blocks.map((b) => {
          const block = b as { type: 'tool_use'; id?: string; name?: string; input?: Record<string, unknown> };
          return {
            name: block.name,
            input: block.input,
            result: findToolResult(block.id, messageIndex),
            toolId: block.id,
          };
        });

        if (readItems.length === 1) {
          return (
            <div key={`${messageIndex}-readgroup-${grouped.startIndex}`} className="content-block">
              <ReadToolBlock
                input={readItems[0].input}
                result={readItems[0].result}
                toolId={readItems[0].toolId}
              />
            </div>
          );
        }

        return (
          <div key={`${messageIndex}-readgroup-${grouped.startIndex}`} className="content-block">
            <ReadToolGroupBlock items={readItems} />
          </div>
        );
      }

      if (grouped.type === 'edit_group') {
        const editItems = grouped.blocks.map((b) => {
          const block = b as { type: 'tool_use'; id?: string; name?: string; input?: Record<string, unknown> };
          return {
            name: block.name,
            input: block.input,
            result: findToolResult(block.id, messageIndex),
            toolId: block.id,
          };
        });

        // Always route through EditToolBlock so the instance stays stable as
        // edits stream in (1 -> 2 -> ...). It renders the inline-diff view for
        // a single item and delegates to the grouped list view for multiple,
        // without unmounting on the transition.
        return (
          <div key={`${messageIndex}-editgroup-${grouped.startIndex}`} className="content-block">
            <EditToolBlock items={editItems} />
          </div>
        );
      }

      if (grouped.type === 'bash_group') {
        const bashItems = grouped.blocks.map((b) => {
          const block = b as { type: 'tool_use'; id?: string; name?: string; input?: Record<string, unknown> };
          return {
            name: block.name,
            input: block.input,
            result: findToolResult(block.id, messageIndex),
            toolId: block.id,
          };
        });

        if (bashItems.length === 1) {
          return (
            <div key={`${messageIndex}-bashgroup-${grouped.startIndex}`} className="content-block">
              <BashToolBlock
                name={bashItems[0].name}
                input={bashItems[0].input}
                result={bashItems[0].result}
                toolId={bashItems[0].toolId}
              />
            </div>
          );
        }

        return (
          <div key={`${messageIndex}-bashgroup-${grouped.startIndex}`} className="content-block">
            <BashToolGroupBlock items={bashItems} deniedToolIds={window.__deniedToolIds} />
          </div>
        );
      }

      if (grouped.type === 'search_group') {
        const searchItems = grouped.blocks.map((b) => {
          const block = b as { type: 'tool_use'; id?: string; name?: string; input?: Record<string, unknown> };
          return {
            name: block.name,
            input: block.input,
            result: findToolResult(block.id, messageIndex),
          };
        });

        if (searchItems.length === 1) {
          return (
            <div key={`${messageIndex}-searchgroup-${grouped.startIndex}`} className="content-block">
              <ContentBlockRenderer
                block={grouped.blocks[0]}
                messageIndex={messageIndex}
                messageType={message.type}
                isStreaming={isMessageStreaming}
                isThinkingExpanded={false}
                isThinking={isThinking}
                isLastMessage={isLast}
                isLastBlock={grouped.startIndex === renderedBlocks.length - 1}
                t={t}
                onToggleThinking={() => {}}
                findToolResult={findToolResult}
              />
            </div>
          );
        }

        return (
          <div key={`${messageIndex}-searchgroup-${grouped.startIndex}`} className="content-block">
            <SearchToolGroupBlock items={searchItems} />
          </div>
        );
      }

      if (grouped.type === 'agent_group') {
        const agentToolId = grouped.agentBlock.type === 'tool_use' ? grouped.agentBlock.id : undefined;
        return (
          <div key={`agentgroup-${agentToolId ?? grouped.startIndex}`} className="content-block">
            <AgentGroupBlock
              agentBlock={grouped.agentBlock}
              followingBlocks={grouped.followingBlocks}
              messageIndex={messageIndex}
              isStreaming={isMessageStreaming}
              isLastMessage={isLast}
              isThinking={isThinking}
              findToolResult={findToolResult}
            />
          </div>
        );
      }

      const { block, originalIndex: blockIndex } = grouped;

      return (
        <div key={`${messageIndex}-${blockIndex}`} className="content-block">
          <ContentBlockRenderer
            block={block}
            messageIndex={messageIndex}
            messageType={message.type}
            isStreaming={isMessageStreaming}
            isThinkingExpanded={isThinkingExpanded(blockIndex)}
            isThinking={isThinking}
            isLastMessage={isLast}
            isLastBlock={blockIndex === renderedBlocks.length - 1}
            t={t}
            onToggleThinking={() => toggleThinking(blockIndex)}
            findToolResult={findToolResult}
          />
        </div>
      );
    };

    return groupedBlocks.map(renderGroup);
  };

  if (isEmptyStreamingPlaceholder && !showStreamingConnectHint) {
    return <></>;
  }

  return (
    <div
      className={`message ${message.type}${isLast ? ' is-last-message' : ''}${isProviderNotConfigured ? ' provider-not-configured' : ''}`}
      ref={anchorRefCallback}
      data-message-anchor-id={message.type === 'user' ? messageKey : undefined}
    >
      {/* Role label for non-user/assistant messages — hidden for notification types */}
      {message.type !== 'assistant' && message.type !== 'user'
        && message.type !== 'notification' && message.type !== 'task_notification'
        && message.type !== 'compaction' && (
        <div className="message-role-label">
          {message.type}
        </div>
      )}

      <div className="message-content">
        {renderGroupedBlocks()}
      </div>

      {/* Footer below the user bubble: timestamp + hover-revealed pure-icon actions */}
      {message.type === 'user' && (
        <div className="message-user-footer">
          {message.timestamp && (
            <span className="message-timestamp-footer">
              {formatTime(message.timestamp)}
            </span>
          )}
          <div className="message-user-actions">
            {hasCopyableText && (
              <>
                <CopyButton
                  className="message-copy-btn-inline"
                  isCopied={copiedMessageIndex === messageIndex}
                  onClick={handleCopyMessage}
                  copyLabel={t('markdown.copyMessage')}
                  copySuccessText={t('markdown.copySuccess')}
                />
                <QuoteButton
                  className="message-copy-btn-inline"
                  isQuoted={quotedMessageIndex === messageIndex}
                  onClick={handleQuoteMessage}
                  quoteLabel={t('markdown.quoteMessage', 'Quote message')}
                  quoteSuccessText={t('markdown.quoteSuccess', 'Quoted!')}
                />
              </>
            )}
            {onFork && (
              <IconActionButton
                className="message-copy-btn-inline"
                label={forkDisabled ? t('chat.forkDisabledTooltip') : t('chat.forkTooltip')}
                onClick={() => { if (!forkDisabled) onFork(message); }}
                disabled={forkDisabled}
              >
                <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="18" r="3" />
                  <circle cx="6" cy="6" r="3" />
                  <circle cx="18" cy="6" r="3" />
                  <path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9" />
                  <path d="M12 12v3" />
                </svg>
              </IconActionButton>
            )}
            {isLatestUserMessage && onUndo && (
              <IconActionButton
                className="message-copy-btn-inline message-undo-btn-inline"
                label={t('chat.undoTooltip')}
                onClick={() => onUndo(message)}
              >
                <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 7v6h6" />
                  <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
                </svg>
              </IconActionButton>
            )}
          </div>
        </div>
      )}

      {/* Duration, token usage, and hover-revealed copy/quote actions below assistant message */}
      {message.type === 'assistant' && (() => {
        const showActions = !isMessageStreaming && hasCopyableText;
        let showMeta = false;
        let durationMs: number | null = null;
        let tokenInfo: TokenUsageInfo | null = null;
        let cacheHitLabel = '';
        let reasoningLabel = '';
        let tokenDetailTitle = '';
        let durationLabel = '';

        if (!isAssistantStreamingForFooter && !isAssistantTurnActiveForFooter) {
          // 中间纯工具调用步骤（非终态回复）不展示回合终态耗时
          const contentBlocks = getContentBlocks(message);
          const hasText = contentBlocks.some((b) => b.type === 'text' && typeof b.text === 'string' && b.text.trim().length > 0);
          const hasTool = contentBlocks.some((b) => b.type === 'tool_use');
          if (!(hasTool && !hasText && !isLast)) {
            const rawObj = (message.raw && typeof message.raw === 'object' ? message.raw : {}) as Record<string, unknown>;
            durationMs = typeof message.durationMs === 'number'
              ? message.durationMs
              : (typeof rawObj.durationMs === 'number' && Number.isFinite(rawObj.durationMs) && rawObj.durationMs >= 0
                ? rawObj.durationMs
                : null);
            const hasDuration = durationMs !== null;
            tokenInfo = extractTokenUsage(message.raw);
            if (hasDuration || (detailedOutputEnabled && tokenInfo)) {
              showMeta = true;
              const cacheHitRatio = tokenInfo ? formatCacheHitRatio(tokenInfo) : null;
              cacheHitLabel = cacheHitRatio
                ? t('chat.cacheHitsWithRatio', {
                  tokens: formatTokenCount(tokenInfo!.cacheReadTokens),
                  ratio: cacheHitRatio,
                })
                : '';
              reasoningLabel = tokenInfo && tokenInfo.reasoningTokens > 0
                ? t('chat.reasoningTokensSuffix', { tokens: formatTokenCount(tokenInfo.reasoningTokens) })
                : '';
              tokenDetailTitle = tokenInfo
                ? t('chat.tokenUsageDetail', {
                  input: formatTokenCount(tokenInfo.nonCacheInputTokens),
                  cacheWrite: formatTokenCount(tokenInfo.cacheCreationTokens),
                  cacheRead: formatTokenCount(tokenInfo.cacheReadTokens),
                  output: formatTokenCount(tokenInfo.outputTokens),
                })
                : '';
              durationLabel = durationMs !== null
                ? `${t('chat.totalDuration')} ${formatDurationMs(durationMs)}`
                : '';
            }
          }
        }

        if (!showMeta && !showActions) return null;

        return (
          <div className="message-assistant-footer">
            {showMeta && (
              <div className="message-duration">
                <span className="message-duration-inner">
                  {durationMs !== null && (
                    <span
                      className="message-duration-time"
                      data-tooltip={durationLabel}
                      aria-label={durationLabel}
                    >
                      <svg className="message-duration-flag" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <polyline points="12 7 12 12 15 14" />
                      </svg>
                      <span className="message-duration-value">{formatDurationMs(durationMs)}</span>
                    </span>
                  )}
                  {detailedOutputEnabled && tokenInfo && (
                    <>
                      {durationMs !== null && <span className="message-duration-separator">·</span>}
                      <span
                        className="message-duration-tokens"
                        data-tooltip={tokenDetailTitle}
                      >
                        {t('chat.tokenUsage', {
                          input: `${formatTokenCount(tokenInfo.inputTokens)}${cacheHitLabel}`,
                          output: `${formatTokenCount(tokenInfo.outputTokens)}${reasoningLabel}`,
                        })}
                      </span>
                      {tokenInfo.costUsd !== undefined && (
                        <>
                          <span className="message-duration-separator">·</span>
                          <span className="message-duration-tokens">{formatUsdCost(tokenInfo.costUsd)}</span>
                        </>
                      )}
                    </>
                  )}
                </span>
              </div>
            )}
            {showActions && (
              <div className="message-assistant-actions">
                <CopyButton
                  className="message-copy-btn-inline"
                  isCopied={copiedMessageIndex === messageIndex}
                  onClick={handleCopyMessage}
                  copyLabel={t('markdown.copyMessage')}
                  copySuccessText={t('markdown.copySuccess')}
                />
                <QuoteButton
                  className="message-copy-btn-inline"
                  isQuoted={quotedMessageIndex === messageIndex}
                  onClick={handleQuoteMessage}
                  quoteLabel={t('markdown.quoteMessage', 'Quote message')}
                  quoteSuccessText={t('markdown.quoteSuccess', 'Quoted!')}
                />
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
});
