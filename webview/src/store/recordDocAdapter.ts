/**
 * Adapter: record-level transcript document → the message shape the existing
 * renderer consumes (only while the migration is dual-written).
 *
 * <p>This is the one place where the engine's part model is mapped onto the
 * renderer's block list. It is a pure projection, not a second source of truth:
 * the document stays the owner, and every render is derived from it.</p>
 */

import type { ClaudeContentOrResultBlock, ClaudeMessage } from '../types';
import type { TranscriptDoc, TranscriptPart, TranscriptRecord } from './transcriptDoc';

const EMPTY: ClaudeMessage[] = [];
const EMPTY_PARTS: TranscriptPart[] = [];
const MAX_TOOL_CONTENT_CHARS = 20_000;
const UNKNOWN_TURN = '__unknown_turn__';

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isoTime(createdAt: number | null | undefined): string {
  const value = typeof createdAt === 'number' && createdAt > 0 ? createdAt : 0;
  return new Date(value).toISOString();
}

function toolNameOf(part: TranscriptPart): string {
  const name = typeof part.tool === 'string' ? part.tool : '';
  return name === 'shell' ? 'bash' : name;
}

/** Turn usage in the shape the footer already understands. */
function usageFromTokens(tokens: unknown): Record<string, number> | undefined {
  if (!tokens || typeof tokens !== 'object') return undefined;
  const raw = tokens as Record<string, unknown>;
  const cache = raw.cache && typeof raw.cache === 'object'
    ? raw.cache as Record<string, unknown>
    : {};
  const input = numberOf(raw.input);
  const output = numberOf(raw.output);
  const reasoning = numberOf(raw.reasoning);
  const cacheRead = numberOf(cache.read);
  const cacheWrite = numberOf(cache.write);
  let total = numberOf(raw.total);
  if (total <= 0) total = input + output + reasoning + cacheRead + cacheWrite;
  return {
    input_tokens: input,
    output_tokens: output + reasoning,
    reasoning_tokens: reasoning,
    cache_read_input_tokens: cacheRead,
    cache_creation_input_tokens: cacheWrite,
    total_tokens: total,
  };
}

function addUsage(target: Record<string, number>, usage: Record<string, number>): void {
  for (const [key, value] of Object.entries(usage)) {
    target[key] = numberOf(target[key]) + value;
  }
}

function toolState(part: TranscriptPart): Record<string, unknown> {
  return part.state && typeof part.state === 'object'
    ? part.state as Record<string, unknown>
    : {};
}

interface RecordToMessageOptions {
  /** The turn-level wall clock, set only on the last AI row of a turn. */
  durationMs?: number;
  /** Suppress per-record usage; the turn projection stamps the aggregate. */
  includeUsage?: boolean;
  /** User prompts render user-authored content; execution parts are AI-side. */
  includeToolParts?: boolean;
}

/**
 * One record → one renderer message.
 *
 * <p>A tool result lives inside its assistant record's block list, exactly
 * where the engine put it. The renderer already resolves tool results by
 * scanning `raw.message.content`, so no synthetic user row is needed.</p>
 */
function recordToMessage(record: TranscriptRecord, options: RecordToMessageOptions = {}): ClaudeMessage {
  const blocks: ClaudeContentOrResultBlock[] = [];
  const textChunks: string[] = [];
  const parts = Array.isArray(record.parts) ? record.parts : [];

  for (const part of parts) {
    const type = typeof part.type === 'string' ? part.type : '';
    if (type === 'text') {
      const text = textOf(part.text);
      if (text) {
        textChunks.push(text);
        blocks.push({ type: 'text', text });
      }
    } else if (type === 'reasoning' || type === 'thinking') {
      const text = textOf(part.text ?? part.thinking);
      if (text) {
        blocks.push({ type: 'thinking', thinking: text, text });
      }
    } else if (type === 'tool') {
      if (options.includeToolParts === false) continue;
      const state = toolState(part);
      const toolUseId = typeof part.callID === 'string' && part.callID
        ? part.callID
        : (typeof part.id === 'string' ? part.id : '');
      const input = state.input && typeof state.input === 'object'
        ? state.input as Record<string, unknown>
        : {};
      blocks.push({
        type: 'tool_use',
        id: toolUseId,
        name: toolNameOf(part),
        input,
      });
      const status = typeof state.status === 'string' ? state.status : '';
      if (status === 'completed' || status === 'error') {
        const rawContent = status === 'error' ? textOf(state.error) : textOf(state.output);
        const content = rawContent.length > MAX_TOOL_CONTENT_CHARS
          ? `${rawContent.slice(0, MAX_TOOL_CONTENT_CHARS)}\n[truncated]`
          : rawContent;
        blocks.push({
          type: 'tool_result',
          tool_use_id: toolUseId,
          content,
          is_error: status === 'error',
        });
      }
    } else if (type === 'file') {
      const mime = textOf(part.mime);
      const filename = textOf(part.filename);
      if (mime.startsWith('image/')) {
        blocks.push({ type: 'image', src: textOf(part.url), mediaType: mime, alt: filename });
      } else if (filename) {
        blocks.push({ type: 'attachment', fileName: filename, mediaType: mime });
      }
    }
    // step / patch / snapshot / unknown parts are bookkeeping, not content.
  }

  const content = textChunks.join('');
  const includeUsage = options.includeUsage !== false;
  const usage = includeUsage ? usageFromTokens(record.tokens) : undefined;
  const isCompaction = record.summary === true || record.role === 'compaction';
  const role = record.role === 'user' ? 'user'
    : record.role === 'error' ? 'error'
      : record.role === 'compaction' ? 'compaction'
        : 'assistant';

  const durationMs = options.durationMs;
  const message: ClaudeMessage = {
    type: role as ClaudeMessage['type'],
    id: record.id,
    content,
    timestamp: isoTime(record.createdAt),
    isStreaming: record.status === 'streaming',
    raw: {
      id: record.id,
      type: role,
      ...(record.model ? { model: record.model } : {}),
      ...(includeUsage && record.tokens && typeof record.tokens === 'object'
        ? { tokens: record.tokens }
        : {}),
      ...(usage ? { turnUsage: usage } : {}),
      ...(durationMs != null ? { durationMs } : {}),
      ...(record.cost != null ? { turnCostUsd: record.cost } : {}),
      message: { content: blocks as ClaudeContentOrResultBlock[] },
    },
  };
  if (typeof record.turnId === 'number' && record.turnId > 0) {
    message.__turnId = record.turnId;
  }
  if (typeof record.turnID === 'string' && record.turnID) {
    message.__turnID = record.turnID;
  }
  if (durationMs != null) {
    message.durationMs = durationMs;
  }
  if (isCompaction) {
    // opencode owns the compaction lifecycle (`Session.Message.Compaction.status`).
    // Never derive it from the generic record status: a persisted compaction row
    // has no `time.completed`, so that would turn a finished summary into a
    // permanent spinner. A row without an engine status is a finished history
    // summary; it must not be rendered as running.
    const engineStatus = typeof record.compaction?.status === 'string'
      ? record.compaction.status
      : '';
    const status: 'in_progress' | 'completed' | 'failed' =
      engineStatus === 'failed'
        ? 'failed'
        : (engineStatus === 'running' || engineStatus === 'in_progress' ? 'in_progress' : 'completed');
    const reason = typeof record.compaction?.reason === 'string'
      ? record.compaction.reason
      : '';
    message.compaction = {
      status,
      reason,
      startedAt: record.createdAt ?? undefined,
      ...(record.completedAt ? { completedAt: record.completedAt } : {}),
      ...(record.tokens && typeof record.tokens === 'object'
        ? { tokens: record.tokens as Record<string, unknown> }
        : {}),
      ...(typeof record.compaction?.error === 'string' && record.compaction.error
        ? { error: record.compaction.error }
        : {}),
    };
  }
  return message;
}

function turnKeyOf(record: TranscriptRecord): string {
  if (typeof record.turnID === 'string' && record.turnID) return record.turnID;
  if (typeof record.id === 'string' && record.id) return record.id;
  return UNKNOWN_TURN;
}

function isToolResultOnly(record: TranscriptRecord): boolean {
  if (record.role !== 'user') return false;
  const parts = Array.isArray(record.parts) ? record.parts : [];
  if (parts.length === 0) return false;
  return parts.every((part) => {
    const type = typeof part.type === 'string' ? part.type : '';
    return type === 'tool' || type === 'tool_result';
  });
}

/**
 * Execution parts belong to the assistant side of the timeline even when the
 * engine attaches them to the user's shell record. Extract them for projection;
 * the record itself stays untouched.
 */
function toolPartsOf(record: TranscriptRecord): TranscriptPart[] {
  if (record.role !== 'user') return EMPTY_PARTS;
  const parts = Array.isArray(record.parts) ? record.parts : EMPTY_PARTS;
  return parts.filter((part) => part && part.type === 'tool');
}

function toolRecordOf(user: TranscriptRecord, parts: TranscriptPart[]): TranscriptRecord {
  return {
    id: `${user.id}:tools`,
    role: 'assistant',
    parentID: user.parentID ?? null,
    turnID: user.turnID,
    turnId: user.turnId,
    createdAt: user.createdAt ?? 0,
    // The command's own clock feeds the shell record, not the AI duration.
    completedAt: 0,
    status: user.status,
    model: null,
    tokens: null,
    cost: null,
    summary: false,
    agent: null,
    parts,
  };
}

interface TurnAggregate {
  user?: TranscriptRecord;
  createdAt: number;
  completedAt: number;
  usage: Record<string, number>;
  cost: number;
  hasCost: boolean;
  lastAssistantIndex: number;
  streaming: boolean;
}

function aggregateOf(map: Map<string, TurnAggregate>, key: string): TurnAggregate {
  let aggregate = map.get(key);
  if (!aggregate) {
    aggregate = {
      createdAt: 0,
      completedAt: 0,
      usage: {},
      cost: 0,
      hasCost: false,
      lastAssistantIndex: -1,
      streaming: false,
    };
    map.set(key, aggregate);
  }
  return aggregate;
}

/**
 * Merge all assistant records of one turn segment into a single display row.
 *
 * <p>The ledger keeps one record per engine assistant message. Only this
 * projection collapses them, so message identity, part ids and history
 * upserts stay intact.</p>
 */
function mergeAssistantRecords(
  records: TranscriptRecord[],
  key: string,
  segmentIndex: number,
): TranscriptRecord {
  const first = records[0];
  const last = records[records.length - 1];
  const parts: TranscriptPart[] = [];
  let completedAt = 0;
  for (const record of records) {
    if (Array.isArray(record.parts)) parts.push(...record.parts);
    completedAt = Math.max(completedAt, numberOf(record.completedAt));
  }
  // Synthesized `:tools` rows are execution cards, not the engine answer. Only
  // a real assistant row may decide the segment's terminal status; the host has
  // already kept those rows streaming until the turn settles.
  const assistantRows = records.filter(
    (record) => record.role === 'assistant' && !record.id.endsWith(':tools'),
  );
  const terminalStatus = assistantRows[assistantRows.length - 1]?.status
    ?? last?.status
    ?? 'complete';
  const streaming = terminalStatus === 'streaming';
  const aborted = terminalStatus === 'aborted';
  const errored = terminalStatus === 'error';
  return {
    id: segmentIndex > 0 ? `turn:${key}:${segmentIndex}` : `turn:${key}`,
    role: 'assistant',
    turnID: key,
    createdAt: first.createdAt ?? 0,
    completedAt,
    status: streaming ? 'streaming' : aborted ? 'aborted' : errored ? 'error' : 'complete',
    model: last.model ?? first.model ?? null,
    tokens: null,
    cost: null,
    summary: false,
    agent: last.agent ?? first.agent ?? null,
    parts,
  };
}

/**
 * Project a document into renderer messages.
 *
 * <p>The document is the only source. User prompts are turn boundaries; every
 * assistant record between two prompts is one AI reply in the view. A
 * compaction/error row is emitted at its own position and does not become part
 * of the AI reply, so a turn split by one shows two AI segments.</p>
 */
export function messagesFromRecordDoc(doc: TranscriptDoc): ClaudeMessage[] {
  if (doc.size() === 0) return EMPTY;

  const records = doc.records();
  const userByTurn = new Map<string, TranscriptRecord>();
  for (const record of records) {
    if (record.role === 'user' && !isToolResultOnly(record)) {
      userByTurn.set(turnKeyOf(record), record);
    }
  }

  const messages: ClaudeMessage[] = [];
  const aggregates = new Map<string, TurnAggregate>();
  const emittedUsers = new Set<string>();
  const segmentCounts = new Map<string, number>();
  let currentKey: string | null = null;
  let currentRecords: TranscriptRecord[] = [];
  let currentSegment = 0;
  let latestUserKey: string | null = null;

  const ensureUser = (key: string): void => {
    if (emittedUsers.has(key)) return;
    const user = userByTurn.get(key);
    if (!user) return;
    messages.push(recordToMessage(user, { includeToolParts: false }));
    emittedUsers.add(key);
    const aggregate = aggregateOf(aggregates, key);
    aggregate.user = user;
    aggregate.createdAt = numberOf(user.createdAt);
  };

  const flushAssistant = (): void => {
    if (!currentKey || currentRecords.length === 0) return;
    const key = currentKey;
    ensureUser(key);
    const merged = mergeAssistantRecords(currentRecords, key, currentSegment);
    const message = recordToMessage(merged, { includeUsage: false });
    messages.push(message);
    const aggregate = aggregateOf(aggregates, key);
    aggregate.lastAssistantIndex = messages.length - 1;
    aggregate.streaming = merged.status === 'streaming';
    aggregate.completedAt = Math.max(aggregate.completedAt, numberOf(merged.completedAt));
    for (const record of currentRecords) {
      const usage = usageFromTokens(record.tokens);
      if (usage) addUsage(aggregate.usage, usage);
      if (typeof record.cost === 'number' && Number.isFinite(record.cost)) {
        aggregate.cost += record.cost;
        aggregate.hasCost = true;
      }
    }
    currentKey = null;
    currentRecords = [];
  };

  const finalizeTurn = (key: string): void => {
    const aggregate = aggregates.get(key);
    if (!aggregate || aggregate.lastAssistantIndex < 0) return;
    const message = messages[aggregate.lastAssistantIndex];
    if (!message) return;
    if (Object.keys(aggregate.usage).length > 0) {
      const raw = typeof message.raw === 'object' && message.raw ? message.raw : {};
      message.raw = { ...raw, turnUsage: aggregate.usage };
    }
    if (aggregate.hasCost) {
      const raw = typeof message.raw === 'object' && message.raw ? message.raw : {};
      message.raw = { ...raw, turnCostUsd: aggregate.cost };
    }
    if (!aggregate.streaming && aggregate.createdAt > 0 && aggregate.completedAt > aggregate.createdAt) {
      message.durationMs = aggregate.completedAt - aggregate.createdAt;
      const raw = typeof message.raw === 'object' && message.raw ? message.raw : {};
      message.raw = { ...raw, durationMs: message.durationMs };
    }
  };

  for (const record of records) {
    if (record.role === 'user') {
      if (isToolResultOnly(record)) continue;
      const key = turnKeyOf(record);
      if (currentKey !== null && currentKey !== key) {
        const previousKey = currentKey;
        flushAssistant();
        finalizeTurn(previousKey);
      }
      latestUserKey = key;
      ensureUser(key);
      if (currentKey !== key) {
        currentKey = key;
        currentRecords = [];
        currentSegment = segmentCounts.get(key) ?? 0;
        segmentCounts.set(key, currentSegment + 1);
      }
      // A shell command row is user-authored text; its execution card belongs
      // to the AI-side stream of the same turn.
      const toolParts = toolPartsOf(record);
      if (toolParts.length > 0) {
        currentRecords.push(toolRecordOf(record, toolParts));
      }
      continue;
    }

    if (record.role === 'assistant') {
      const key: string = (typeof record.turnID === 'string' && record.turnID)
        || latestUserKey
        || UNKNOWN_TURN;
      if (currentKey !== null && currentKey !== key) {
        const previousKey = currentKey;
        flushAssistant();
        finalizeTurn(previousKey);
      }
      if (currentKey !== key) {
        currentKey = key;
        currentRecords = [];
        currentSegment = segmentCounts.get(key) ?? 0;
        segmentCounts.set(key, currentSegment + 1);
      }
      ensureUser(key);
      currentRecords.push(record);
      continue;
    }

    // Compaction/error/notification rows sit at their own timeline position,
    // but they do not end the user turn: later assistant output still belongs
    // to the same prompt.
    flushAssistant();
    messages.push(recordToMessage(record));
  }

  if (currentKey) {
    const key = currentKey;
    flushAssistant();
    finalizeTurn(key);
  }
  for (const key of aggregates.keys()) {
    finalizeTurn(key);
  }
  return messages.length === 0 ? EMPTY : messages;
}

export { recordToMessage };
