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
const MAX_TOOL_CONTENT_CHARS = 20_000;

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

function toolState(part: TranscriptPart): Record<string, unknown> {
  return part.state && typeof part.state === 'object'
    ? part.state as Record<string, unknown>
    : {};
}

/**
 * One record → one renderer message.
 *
 * <p>A tool result lives inside its assistant record's block list, exactly
 * where the engine put it. The renderer already resolves tool results by
 * scanning `raw.message.content`, so no synthetic user row is needed.</p>
 */
function recordToMessage(record: TranscriptRecord): ClaudeMessage {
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
  const durationMs = record.completedAt && record.completedAt > (record.createdAt ?? 0)
    ? record.completedAt - (record.createdAt ?? 0)
    : undefined;
  const usage = usageFromTokens(record.tokens);
  const isCompaction = record.summary === true;
  const role = record.role === 'user' ? 'user'
    : record.role === 'error' ? 'error'
      : record.role === 'compaction' ? 'compaction'
        : 'assistant';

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
      ...(record.tokens && typeof record.tokens === 'object' ? { tokens: record.tokens } : {}),
      ...(usage ? { turnUsage: usage } : {}),
      ...(durationMs != null ? { durationMs } : {}),
      ...(record.cost != null ? { turnCostUsd: record.cost } : {}),
      message: { content: blocks as ClaudeContentOrResultBlock[] },
    },
  };
  if (typeof record.turnId === 'number' && record.turnId > 0) {
    message.__turnId = record.turnId;
  }
  if (durationMs != null) {
    message.durationMs = durationMs;
  }
  if (isCompaction) {
    message.compaction = {
      status: record.status === 'complete' ? 'completed'
        : record.status === 'error' ? 'failed' : 'in_progress',
      reason: 'auto',
      startedAt: record.createdAt ?? undefined,
      completedAt: record.completedAt || undefined,
      ...(durationMs != null ? { durationMs } : {}),
      ...(record.tokens && typeof record.tokens === 'object'
        ? { tokens: record.tokens as Record<string, unknown> }
        : {}),
    };
  }
  return message;
}

export interface AdapterInputs {
  /** Optimistic bubbles the host has not echoed yet. */
  local?: ClaudeMessage[];
  /** Terminal error rows the record stream does not carry. */
  errors?: ClaudeMessage[];
}

/**
 * Project a document into renderer messages.
 *
 * <p>Returns `EMPTY` when the document has no rows, which lets the caller keep
 * using the legacy transcript until the first `transcript.open` arrives.</p>
 */
export function messagesFromRecordDoc(doc: TranscriptDoc, inputs: AdapterInputs = {}): ClaudeMessage[] {
  if (doc.size() === 0) return EMPTY;
  const messages = doc.records().map(recordToMessage);
  const local = inputs.local ?? EMPTY;
  for (const message of local) messages.push(message);
  const errors = inputs.errors ?? EMPTY;
  for (const message of errors) messages.push(message);
  return messages;
}

export { recordToMessage };
