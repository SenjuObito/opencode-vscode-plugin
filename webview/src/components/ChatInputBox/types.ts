/**
 * Input box component type definitions
 * Feature: 004-refactor-input-box
 */
import type { ClaudeMessage } from '../../types';
import type { QueuedMessage, TabQueueErrorView } from '../../store/tabQueueStore';

// ============================================================
// Core Entity Types
// ============================================================

/**
 * File tag information for backend context injection (Codex mode)
 */
export interface FileTagInfo {
  /** Display path (as shown in tag) */
  displayPath: string;
  /** Absolute path (for file reading) */
  absolutePath: string;
}

/**
 * File attachment
 */
export interface Attachment {
  /** Unique identifier */
  id: string;
  /** Original filename */
  fileName: string;
  /** MIME type */
  mediaType: string;
  /** Base64 encoded content */
  data: string;
}

/**
 * Code snippet (from editor selection)
 */
export interface CodeSnippet {
  /** Unique identifier */
  id: string;
  /** File path (relative) */
  filePath: string;
  /** Start line number */
  startLine?: number;
  /** End line number */
  endLine?: number;
}

/**
 * Image media type constants
 */
export const IMAGE_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
] as const;

export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

/**
 * Check if attachment is an image
 */
export function isImageAttachment(attachment: Attachment): boolean {
  return IMAGE_MEDIA_TYPES.includes(attachment.mediaType as ImageMediaType);
}

// ============================================================
// Completion System Types
// ============================================================

/**
 * Completion item type
 */
export type CompletionType =
  | 'file'
  | 'directory'
  | 'command'
  | 'agent'
  | 'prompt'
  | 'terminal'
  | 'service'
  | 'info'
  | 'separator'
  | 'section-header';

/**
 * Dropdown menu item data
 */
export interface DropdownItemData {
  /** Unique identifier */
  id: string;
  /** Display text */
  label: string;
  /** Description text */
  description?: string;
  /** Icon class name */
  icon?: string;
  /** Item type */
  type: CompletionType;
  /** Whether selected (for selectors) */
  checked?: boolean;
  /** Associated data */
  data?: Record<string, unknown>;
}

/**
 * File item (returned from Java)
 */
export interface FileItem {
  /** Filename */
  name: string;
  /** Relative path */
  path: string;
  /** Absolute path (optional) */
  absolutePath?: string;
  /** Type */
  type: 'file' | 'directory' | 'terminal' | 'service';
  /** Extension */
  extension?: string;
}

/**
 * Command item (returned from Java)
 */
export interface CommandItem {
  /** Command identifier */
  id: string;
  /** Display name */
  label: string;
  /** Description */
  description?: string;
  /** Category */
  category?: string;
}

/**
 * Dropdown menu position
 */
export interface DropdownPosition {
  /** Top coordinate (px) */
  top: number;
  /** Left coordinate (px) */
  left: number;
  /** Width (px) */
  width: number;
  /** Height (px) */
  height: number;
}

/**
 * Trigger query information
 */
export interface TriggerQuery {
  /** Trigger symbol ('@' or '/' or '#' or '!') */
  trigger: string;
  /** Search keyword */
  query: string;
  /** Character offset position of trigger symbol */
  start: number;
  /** Character offset position of query end */
  end: number;
}

// ============================================================
// Mode and Model Types
// ============================================================

/**
 * Permission mode for conversations.
 * For opencode this is simply the selected primary agent id (e.g. 'build', 'plan',
 * or a user-defined primary agent). The old 'default' value is mapped to 'build'
 * for backward compatibility.
 */
export type PermissionMode = string;

/**
 * Mode information — now derived from opencode primary agents at runtime.
 */
export interface ModeInfo {
  id: string;
  label: string;
  icon: string;
  disabled?: boolean;
  tooltip?: string;
  description?: string;
}

/**
 * Model information
 */
export interface ModelInfo {
  id: string;
  label: string;
  description?: string;
  /** opencode model variants（推理力度档位 id 列表，来自 daemon 目录）。 */
  variants?: string[];
  /**
   * 模型总上下文额度（models.dev `limit.context`，token 数）。
   * host 侧另有权威副本用于用量环，这里保留原始值以免前端二次丢字段。
   */
  contextWindow?: number;
}

/** OpenCode default: omit `--model` so CLI resolves its own default. */
export const OPENCODE_DEFAULT_MODEL_ID = 'opencode-default';

export const OPENCODE_MODELS: ModelInfo[] = [
  {
    id: OPENCODE_DEFAULT_MODEL_ID,
    label: 'OpenCode Default',
    description: 'Use OpenCode CLI default model',
  },
];

/**
 * AI provider information
 */
export interface ProviderInfo {
  id: string;
  label: string;
  icon: string;
  enabled: boolean;
}

/**
 * Available AI providers
 */
export const AVAILABLE_PROVIDERS: ProviderInfo[] = [
  { id: 'opencode', label: 'OpenCode', icon: 'codicon-terminal', enabled: true },
];

/**
 * Reasoning Effort (thinking depth)
 * Controls the depth of reasoning for AI models
 */
export type ReasoningEffort = 'default' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/**
 * Reasoning level information
 */
export interface ReasoningInfo {
  id: ReasoningEffort;
  label: string;
  icon: string;
  description?: string;
}

/**
 * Available reasoning levels
 */
export const REASONING_LEVELS: ReasoningInfo[] = [
  {
    id: 'none',
    label: 'None',
    icon: 'codicon-circle-slash',
    description: 'Disable reasoning',
  },
  {
    id: 'low',
    label: 'Low',
    icon: 'codicon-circle-small',
    description: 'Quick responses with basic reasoning',
  },
  {
    id: 'medium',
    label: 'Medium',
    icon: 'codicon-circle-filled',
    description: 'Balanced thinking with moderate token savings',
  },
  {
    id: 'high',
    label: 'High',
    icon: 'codicon-circle-large-filled',
    description: 'Deep reasoning for complex tasks',
  },
  {
    id: 'xhigh',
    label: 'XHigh',
    icon: 'codicon-flame',
    description: 'Extra deep reasoning for demanding tasks',
  },
  {
    id: 'max',
    label: 'Max',
    icon: 'codicon-rocket',
    description: 'Maximum reasoning depth',
  },
];

/**
 * Determine the recommended reasoning effort for a list of variant IDs.
 * Preference: 'medium' -> 'low' -> first available variant.
 */
export function getRecommendedReasoningEffort(variants?: string[]): ReasoningEffort | undefined {
  if (!variants || variants.length === 0) {
    return undefined;
  }
  const cleanVariants = variants.filter(v => v !== 'default');
  if (cleanVariants.length === 0) {
    return undefined;
  }
  // `none` means "thinking disabled". Prefer an actual thinking level when the
  // model offers one; only fall back to `none` if it is all the model has.
  const thinkingVariants = cleanVariants.filter(v => v !== 'none');
  if (thinkingVariants.includes('medium')) {
    return 'medium';
  }
  if (thinkingVariants.includes('low')) {
    return 'low';
  }
  return (thinkingVariants[0] ?? cleanVariants[0]) as ReasoningEffort;
}

/**
 * Check if a model is known to not support reasoning effort variants (e.g. MiMo).
 */
export function isKnownNonReasoningModel(modelId?: string): boolean {
  if (!modelId) return false;
  const lower = modelId.toLowerCase();
  return lower.includes('mimo');
}

/**
 * Compute the visible reasoning levels for a model.
 * opencode reasoning effort = model variants (per-model, see docs/models#variants).
 *
 * 移植自 idea（同签名的唯一实现）。此前这里的实现是简化版：忽略 selectedModel、
 * `modelVariants` 为空时回落到全部档位 —— 结果是选择器**永远不会隐藏**，
 * 且把只在目录里出现的 `none` 当成了默认档。
 */
export function getAvailableReasoningLevels(
  _provider?: string,
  selectedModel?: string,
  modelVariants?: string[],
): ReasoningInfo[] {
  if (modelVariants === undefined) {
    if (isKnownNonReasoningModel(selectedModel)) {
      return [];
    }
    // Legacy/v1 catalogs do not advertise variants. The legacy UI exposes the
    // classic levels; `none` is a catalog-provided variant, not a default.
    return REASONING_LEVELS.filter(level => level.id !== 'none');
  }
  if (modelVariants.length === 0) {
    return [];
  }

  const known = new Map(REASONING_LEVELS.map((level) => [level.id, level]));
  const levels: ReasoningInfo[] = [];
  for (const id of modelVariants) {
    if (id === 'default') continue;
    levels.push(known.get(id as ReasoningEffort) ?? {
      id: id as ReasoningEffort,
      label: id.charAt(0).toUpperCase() + id.slice(1),
      icon: 'codicon-circle-filled',
      description: id,
    });
  }
  return levels;
}

// ============================================================
// Usage Types
// ============================================================

/**
 * Usage information
 */
export interface UsageInfo {
  /** Usage percentage (0-100) */
  percentage: number;
  /** Used amount */
  used?: number;
  /** Total amount */
  total?: number;
}

// ============================================================
// Component Ref Handle Types
// ============================================================

/**
 * ChatInputBox imperative API
 * Used for performance optimization - uncontrolled mode with imperative access
 */
export interface ChatInputBoxHandle {
  /** Get current input text content */
  getValue: () => string;
  /** Set input text content */
  setValue: (value: string) => void;
  /** Focus the input element */
  focus: () => void;
  /** Clear input content */
  clear: () => void;
  /** Check if input has content */
  hasContent: () => boolean;
  /** Get file tags from input (for Codex context injection) */
  getFileTags: () => FileTagInfo[];
  /**
   * 恢复草稿的 file tags（切 tab 回填输入框）。
   * 只写文本不够：需要先把 displayPath → absolutePath 写回映射再重绘，否则 chip 退化成纯文本。
   */
  restoreFileTags?: (tags: FileTagInfo[]) => void;
  /** Current attachment list (uncontrolled mode keeps it inside this component). */
  getAttachments?: () => Attachment[];
  /** Replace the attachment list when a tab switch restores its draft. */
  setAttachments?: (attachments: Attachment[]) => void;
  /** Extract quotes map currently present in input */
  getQuotes?: () => Record<string, { text: string }>;
  /** Re-register quotes into registry and convert any quote tokens to quote chips */
  restoreQuoteTags?: (quotes?: Record<string, { text: string }>) => void;
  /** Convert quote tokens in DOM to chip elements */
  renderQuoteTags?: () => void;
}

// ============================================================
// Component Props Types
// ============================================================

/**
 * ChatInputBox component props
 */
export interface ChatInputBoxProps {
  /** Whether loading */
  isLoading?: boolean;
  /** Current model */
  selectedModel?: string;
  /** Current permission mode */
  permissionMode?: PermissionMode;
  /** Current provider */
  currentProvider?: string;
  /** Usage percentage */
  usagePercentage?: number;
  /** Used context tokens */
  usageUsedTokens?: number;
  /** Maximum context tokens */
  usageMaxTokens?: number;
  /** Whether to show usage */
  showUsage?: boolean;
  /** Whether always thinking is enabled */
  alwaysThinkingEnabled?: boolean;
  /** Toggle thinking mode callback */
  onToggleThinking?: (enabled: boolean) => void;
  /** Attachment list */
  attachments?: Attachment[];
  /** Placeholder text */
  placeholder?: string;
  /** Whether disabled */
  disabled?: boolean;
  /** Controlled mode: input content */
  value?: string;

  /** Current active file */
  activeFile?: string;
  /** Selected lines info (e.g., "L10-20") */
  selectedLines?: string;

  /** Clear context callback */
  onClearContext?: () => void;
  /** Remove code snippet callback */
  onRemoveCodeSnippet?: (id: string) => void;

  // Event callbacks
  /** Submit message */
  onSubmit?: (content: string, attachments?: Attachment[]) => void;
  /** Stop generation */
  onStop?: () => void;
  /** Input change */
  onInput?: (content: string) => void;
  /** Add attachment */
  onAddAttachment?: (files: FileList) => void;
  /** Remove attachment */
  onRemoveAttachment?: (id: string) => void;
  /** Switch mode */
  onModeSelect?: (mode: PermissionMode) => void;
  /** Switch model */
  onModelSelect?: (modelId: string) => void;
  /** Current reasoning effort */
  reasoningEffort?: ReasoningEffort;
  /** Switch reasoning effort callback */
  onReasoningChange?: (effort: ReasoningEffort) => void;
  /** Send shortcut setting: 'enter' = Enter sends | 'cmdEnter' = Cmd/Ctrl+Enter sends */
  sendShortcut?: 'enter' | 'cmdEnter';

  /** Open model settings (navigate to provider management to add models) */
  onOpenModelSettings?: () => void;


  /** Whether StatusPanel is expanded */
  statusPanelExpanded?: boolean;
  /** Toggle StatusPanel expand/collapse */
  onToggleStatusPanel?: () => void;

  /** SDK installed status (disable input when not installed) */
  sdkInstalled?: boolean;
  /** Daemon status loaded */
  daemonStatusLoaded?: boolean;
  /** Retry daemon status check callback */
  onRetryDaemonStatus?: () => void;
  /** Session loading indicator (transitioning between history sessions) */
  historyLoading?: boolean;
  /** Show toast message */
  addToast?: (message: string, type: 'info' | 'success' | 'warning' | 'error') => void;

  /** Message queue items */
  messageQueue?: QueuedMessage[];
  /** True after a stop: the queue waits for an explicit resume. */
  queuePaused?: boolean;
  /** Last send failure the host reported for an item it put back. */
  queueError?: TabQueueErrorView | null;
  /** Remove message from queue callback */
  onRemoveFromQueue?: (id: string) => void;
  /** User confirmed: continue consuming the queue. */
  onResumeQueue?: () => void;

  /** Whether auto open file is enabled */
  autoOpenFileEnabled?: boolean;
  /** Toggle auto open file enabled */
  onAutoOpenFileEnabledChange?: (enabled: boolean) => void;
  /** Whether long context (1M) is enabled */
  longContextEnabled?: boolean;
  /** Toggle long context callback */
  onLongContextChange?: (enabled: boolean) => void;
  /** Callback to trigger compact command */
  onCompactClick?: () => void;
  /** Messages array for retry / quota notice bar */
  messages?: ClaudeMessage[];
  /** Resolver for message text */
  getMessageText?: (message: ClaudeMessage) => string;
}

/**
 * ButtonArea component props
 */
export interface ButtonAreaProps {
  /** Whether submit disabled */
  disabled?: boolean;
  /** Whether has input content */
  hasInputContent?: boolean;
  /** Whether in conversation */
  isLoading?: boolean;
  /** Current model */
  selectedModel?: string;
  /** Current mode */
  permissionMode?: PermissionMode;
  /** Current provider */
  currentProvider?: string;
  /** Current reasoning effort */
  reasoningEffort?: ReasoningEffort;

  // Event callbacks
  onSubmit?: () => void;
  onStop?: () => void;
  onModeSelect?: (mode: PermissionMode) => void;
  onModelSelect?: (modelId: string) => void;
  /** Switch reasoning effort callback */
  onReasoningChange?: (effort: ReasoningEffort) => void;
  /** Whether always thinking enabled */
  alwaysThinkingEnabled?: boolean;
  /** Toggle thinking mode */
  onToggleThinking?: (enabled: boolean) => void;
  /** Navigate to model management to add models */
  onAddModel?: () => void;
  /** Add file attachment callback (triggered from bottom-right paperclip button) */
  onAddAttachment?: (files: FileList) => void;
  /** Whether long context (1M) is enabled */
  longContextEnabled?: boolean;
  /** Toggle long context callback */
  onLongContextChange?: (enabled: boolean) => void;
}

/**
 * Dropdown component props
 */
export interface DropdownProps {
  /** Whether visible */
  isVisible: boolean;
  /** Position information */
  position: DropdownPosition | null;
  /** Width */
  width?: number;
  /** Y offset */
  offsetY?: number;
  /** X offset */
  offsetX?: number;
  /** Selected index */
  selectedIndex?: number;
  /** Close callback */
  onClose?: () => void;
  /** Children */
  children: React.ReactNode;
}

/**
 * TokenIndicator component props
 */
export interface TokenIndicatorProps {
  /** Percentage (0-100) */
  percentage: number;
  /** Size */
  size?: number;
  /** Used context tokens */
  usedTokens?: number;
  /** Maximum context tokens */
  maxTokens?: number;
}

/**
 * AttachmentList component props
 */
export interface AttachmentListProps {
  /** Attachment list */
  attachments: Attachment[];
  /** Remove attachment callback */
  onRemove?: (id: string) => void;
  /** Preview image callback */
  onPreview?: (attachment: Attachment) => void;
}

/**
 * DropdownItem component props
 */
export interface DropdownItemProps {
  /** Item data */
  item: DropdownItemData;
  /** Whether highlighted */
  isActive?: boolean;
  /** Click callback */
  onClick?: () => void;
  /** Mouse enter callback */
  onMouseEnter?: () => void;
}

// ============================================================
// Message Queue Types
// ============================================================

/**
 * Queued message item.
 *
 * <p>The queue lives on the host, keyed by tab; the view renders the
 * projection. The type is defined in `store/tabQueueStore` so the event
 * callback, the hook and the UI cannot disagree about its shape.</p>
 */
export type {
  QueuedMessage,
  TabQueueErrorView,
  TabQueueSnapshot,
} from '../../store/tabQueueStore';
