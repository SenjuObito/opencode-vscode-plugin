import { describe, expect, it } from 'vitest';
import { messagesFromRecordDoc, recordToMessage } from './recordDocAdapter';
import { TranscriptDoc } from './transcriptDoc';
import type { TranscriptRecord } from './transcriptDoc';

function record(overrides: Partial<TranscriptRecord> = {}): TranscriptRecord {
  return {
    id: 'm1',
    role: 'assistant',
    createdAt: 1_700_000_000_000,
    completedAt: 1_700_000_002_500,
    status: 'complete',
    turnId: 42,
    parts: [{ id: 'p1', type: 'text', text: 'hello' }],
    ...overrides,
  };
}

describe('recordToMessage', () => {
  it('keeps the engine id, timestamp and turn id', () => {
    const message = recordToMessage(record());
    expect(message.id).toBe('m1');
    expect(message.type).toBe('assistant');
    expect(message.content).toBe('hello');
    expect(message.__turnId).toBe(42);
    expect(message.timestamp).toBe(new Date(1_700_000_000_000).toISOString());
  });

  it('marks a streaming record', () => {
    const message = recordToMessage(record({ status: 'streaming', completedAt: 0 }));
    expect(message.isStreaming).toBe(true);
    expect(message.durationMs).toBeUndefined();
  });

  it('maps text, reasoning and tool blocks into raw content', () => {
    const message = recordToMessage(record({
      parts: [
        { id: 'p1', type: 'text', text: 'before' },
        { id: 'p2', type: 'reasoning', text: 'thinking' },
        { id: 'p3', type: 'tool', callID: 'c1', tool: 'shell', state: { status: 'completed', input: { cmd: 'ls' }, output: 'ok' } },
        { id: 'p4', type: 'text', text: 'after' },
      ],
    }));

    const blocks = message.raw?.message?.content as Array<Record<string, unknown>>;
    expect(blocks).toHaveLength(5);
    expect(blocks[0]).toEqual({ type: 'text', text: 'before' });
    expect(blocks[1]).toMatchObject({ type: 'thinking', thinking: 'thinking' });
    // `shell` is rendered as the bash card.
    expect(blocks[2]).toMatchObject({ type: 'tool_use', id: 'c1', name: 'bash' });
    expect(blocks[3]).toMatchObject({ type: 'tool_result', tool_use_id: 'c1', content: 'ok', is_error: false });
    expect(blocks[4]).toEqual({ type: 'text', text: 'after' });
    expect(message.content).toBe('beforeafter');
  });

  it('keeps a failed tool result with its error flag', () => {
    const message = recordToMessage(record({
      parts: [{ id: 'p3', type: 'tool', callID: 'c2', tool: 'read', state: { status: 'error', error: 'denied' } }],
    }));
    const blocks = message.raw?.message?.content as Array<Record<string, unknown>>;
    expect(blocks[1]).toMatchObject({ type: 'tool_result', content: 'denied', is_error: true });
  });

  it('builds turn usage from the engine token shape', () => {
    const message = recordToMessage(record({
      tokens: { input: 10, output: 20, reasoning: 5, cache: { read: 100, write: 7 } },
    }));
    expect(message.raw?.turnUsage).toEqual({
      input_tokens: 10,
      output_tokens: 25,
      reasoning_tokens: 5,
      cache_read_input_tokens: 100,
      cache_creation_input_tokens: 7,
      total_tokens: 142,
    });
  });

  it('marks a summary record as a compaction card', () => {
    const message = recordToMessage(record({ summary: true }));
    expect(message.compaction?.status).toBe('completed');
    expect(message.compaction?.startedAt).toBe(1_700_000_000_000);
  });
});

describe('messagesFromRecordDoc', () => {
  it('returns the document rows plus optimistic bubbles and errors', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 1,
      hasEarlier: false,
      records: [record()],
    });

    const messages = messagesFromRecordDoc(doc, {
      local: [{ type: 'user', content: 'mine', isOptimistic: true }],
      errors: [{ type: 'error', content: 'boom' }],
    });

    expect(messages).toHaveLength(3);
    expect(messages[0].id).toBe('m1');
    expect(messages[1].isOptimistic).toBe(true);
    expect(messages[2].type).toBe('error');
  });

  it('is empty while the document has no rows, so the caller can fall back', () => {
    const doc = new TranscriptDoc();
    expect(messagesFromRecordDoc(doc)).toEqual([]);
  });
});
