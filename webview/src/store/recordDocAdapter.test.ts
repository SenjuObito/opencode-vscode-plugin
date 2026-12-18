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
    turnID: 't1',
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

    const blocks = (message.raw as unknown as { message: { content: Array<Record<string, unknown>> } }).message.content;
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
    const blocks = (message.raw as unknown as { message: { content: Array<Record<string, unknown>> } }).message.content;
    expect(blocks[1]).toMatchObject({ type: 'tool_result', content: 'denied', is_error: true });
  });

  it('builds turn usage from the engine token shape', () => {
    const message = recordToMessage(record({
      tokens: { input: 10, output: 20, reasoning: 5, cache: { read: 100, write: 7 } },
    }));
    expect((message.raw as unknown as { turnUsage?: unknown }).turnUsage).toEqual({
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

  it('takes the compaction status from opencode instead of the record status', () => {
    const message = recordToMessage(record({
      role: 'compaction',
      status: 'streaming',
      completedAt: 0,
      compaction: { status: 'completed', reason: 'manual' },
    }));

    expect(message.compaction?.status).toBe('completed');
    expect(message.compaction?.reason).toBe('manual');
  });

  it('keeps an opencode running compaction as in_progress', () => {
    const message = recordToMessage(record({
      role: 'compaction',
      status: 'complete',
      compaction: { status: 'running', reason: 'auto' },
    }));

    expect(message.compaction?.status).toBe('in_progress');
    expect(message.compaction?.reason).toBe('auto');
  });

  it('keeps an opencode failed compaction and its error', () => {
    const message = recordToMessage(record({
      role: 'compaction',
      status: 'complete',
      compaction: { status: 'failed', reason: 'auto', error: 'Nothing to compact yet' },
    }));

    expect(message.compaction?.status).toBe('failed');
    expect(message.compaction?.error).toBe('Nothing to compact yet');
  });

  it('does not invent a manual or auto reason when opencode omitted it', () => {
    const message = recordToMessage(record({ role: 'compaction', compaction: { status: 'completed' } }));
    expect(message.compaction?.reason).toBe('');
  });
});

describe('messagesFromRecordDoc', () => {
  it('projects every row, including error records, in document order', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 1,
      hasEarlier: false,
      records: [
        record(),
        record({ id: 'm2', role: 'error', parts: [{ id: 'e1', type: 'text', text: 'boom' }] }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages).toHaveLength(2);
    expect(messages[0].id).toBe('turn:t1');
    expect(messages[1].type).toBe('error');
  });

  it('keeps repeated prompts with different ids instead of merging by text', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 1,
      hasEarlier: false,
      records: [
        record({ id: 'u1', role: 'user', turnID: 'u1', parts: [{ id: 'p1', type: 'text', text: 'hi' }] }),
        record({ id: 'u2', role: 'user', turnID: 'u2', parts: [{ id: 'p2', type: 'text', text: 'hi' }] }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages).toHaveLength(2);
    expect(messages.map((message) => message.id)).toEqual(['u1', 'u2']);
  });

  it('aggregates every assistant record of one prompt into one AI reply', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 4,
      hasEarlier: false,
      records: [
        record({
          id: 'u1',
          role: 'user',
          turnID: 'u1',
          createdAt: 1_700_000_000_000,
          completedAt: 0,
          parts: [{ id: 'p0', type: 'text', text: 'question' }],
        }),
        record({
          id: 'a1',
          turnID: 'u1',
          createdAt: 1_700_000_001_000,
          completedAt: 1_700_000_001_500,
          parts: [{ id: 'p1', type: 'text', text: 'first' }],
        }),
        record({
          id: 'a2',
          turnID: 'u1',
          createdAt: 1_700_000_001_600,
          completedAt: 1_700_000_003_000,
          tokens: { input: 10, output: 20 },
          parts: [{ id: 'p2', type: 'text', text: 'second' }],
        }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages).toHaveLength(2);
    expect(messages[0].type).toBe('user');
    expect(messages[1].type).toBe('assistant');
    expect(messages[1].content).toBe('firstsecond');
    expect(messages[1].durationMs).toBe(3_000);
    expect((messages[1].raw as Record<string, unknown>).turnUsage).toMatchObject({
      input_tokens: 10,
      output_tokens: 20,
      total_tokens: 30,
    });
  });

  it('uses the last assistant record as the turn-segment terminal state', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 3,
      hasEarlier: false,
      records: [
        record({ id: 'u1', role: 'user', turnID: 'u1', createdAt: 1_000, completedAt: 0, parts: [{ id: 'u1p', type: 'text', text: 'question' }] }),
        record({ id: 'a1', turnID: 'u1', createdAt: 1_100, completedAt: 0, status: 'streaming', parts: [{ id: 'a1p', type: 'tool', callID: 'c1', tool: 'bash', state: { status: 'completed', input: {}, output: 'ok' } }] }),
        record({ id: 'a2', turnID: 'u1', createdAt: 1_200, completedAt: 1_600, status: 'complete', parts: [{ id: 'a2p', type: 'text', text: 'done' }] }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages[1].isStreaming).toBe(false);
    expect(messages[1].durationMs).toBe(600);
  });

  it('ignores a synthesized tool row when deciding the segment terminal', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 3,
      hasEarlier: false,
      records: [
        record({ id: 'u1', role: 'user', turnID: 'u1', createdAt: 1_000, completedAt: 0, parts: [{ id: 'u1p', type: 'text', text: 'question' }] }),
        record({ id: 'a1', turnID: 'u1', createdAt: 1_100, completedAt: 0, status: 'streaming', parts: [{ id: 'a1p', type: 'text', text: 'first' }] }),
        record({
          id: 'shell:u2',
          role: 'user',
          turnID: 'u1',
          createdAt: 1_200,
          completedAt: 0,
          status: 'complete',
          parts: [
            { id: 'u2p', type: 'text', text: '!pwd' },
            { id: 'sh1', type: 'tool', callID: 'sh1', tool: 'bash', state: { status: 'completed', input: { command: 'pwd' }, output: '/tmp' } },
          ],
        }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages[1].isStreaming).toBe(true);
    expect(messages[1].durationMs).toBeUndefined();
  });

  it('keeps the segment streaming when its last record is still streaming', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 3,
      hasEarlier: false,
      records: [
        record({ id: 'u1', role: 'user', turnID: 'u1', createdAt: 1_000, completedAt: 0, parts: [{ id: 'u1p', type: 'text', text: 'question' }] }),
        record({ id: 'a1', turnID: 'u1', createdAt: 1_100, completedAt: 1_200, status: 'complete' }),
        record({ id: 'a2', turnID: 'u1', createdAt: 1_300, completedAt: 0, status: 'streaming', parts: [{ id: 'a2p', type: 'text', text: 'still' }] }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages[1].isStreaming).toBe(true);
    expect(messages[1].durationMs).toBeUndefined();
  });

  it('keeps separate prompts as separate AI replies', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 4,
      hasEarlier: false,
      records: [
        record({ id: 'u1', role: 'user', turnID: 'u1', createdAt: 1_000, completedAt: 0, parts: [{ id: 'u1p', type: 'text', text: 'one' }] }),
        record({ id: 'a1', turnID: 'u1', createdAt: 1_100, completedAt: 1_500, parts: [{ id: 'a1p', type: 'text', text: 'answer one' }] }),
        record({ id: 'u2', role: 'user', turnID: 'u2', createdAt: 2_000, completedAt: 0, parts: [{ id: 'u2p', type: 'text', text: 'two' }] }),
        record({ id: 'a2', turnID: 'u2', createdAt: 2_100, completedAt: 2_800, parts: [{ id: 'a2p', type: 'text', text: 'answer two' }] }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages.map((message) => message.type)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(messages[1].durationMs).toBe(500);
    expect(messages[3].durationMs).toBe(800);
  });

  it('moves a shell execution card out of the user bubble into the AI stream', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 3,
      hasEarlier: false,
      records: [
        record({
          id: 'shell:u1',
          role: 'user',
          turnID: 'u1',
          createdAt: 1_000,
          completedAt: 0,
          status: 'streaming',
          parts: [
            { id: 'u1p', type: 'text', text: '!pwd' },
            { id: 'sh1', type: 'tool', callID: 'sh1', tool: 'bash', state: { status: 'running', input: { command: 'pwd' } } },
          ],
        }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages.map((message) => message.type)).toEqual(['user', 'assistant']);
    const userBlocks = (messages[0].raw as any)?.message?.content as Array<Record<string, unknown>>;
    expect(userBlocks).toEqual([{ type: 'text', text: '!pwd' }]);
    const assistantBlocks = (messages[1].raw as any)?.message?.content as Array<Record<string, unknown>>;
    expect(assistantBlocks[0]).toMatchObject({ type: 'tool_use', id: 'sh1', name: 'bash' });
    expect(messages[1].isStreaming).toBe(true);
    expect(messages[1].durationMs).toBeUndefined();
  });

  it('merges shell execution parts into the same AI reply as a v1 assistant response', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 4,
      hasEarlier: false,
      records: [
        record({
          id: 'shell:u1',
          role: 'user',
          turnID: 'u1',
          createdAt: 1_000,
          completedAt: 1_400,
          parts: [
            { id: 'u1p', type: 'text', text: '!pwd' },
            { id: 'sh1', type: 'tool', callID: 'sh1', tool: 'bash', state: { status: 'completed', input: { command: 'pwd' }, output: '/tmp' } },
          ],
        }),
        record({ id: 'a1', turnID: 'u1', createdAt: 1_500, completedAt: 2_000, parts: [{ id: 'a1p', type: 'text', text: 'done' }] }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages.map((message) => message.type)).toEqual(['user', 'assistant']);
    const assistantBlocks = (messages[1].raw as any)?.message?.content as Array<Record<string, unknown>>;
    expect(assistantBlocks.map((block) => block.type)).toEqual(['tool_use', 'tool_result', 'text']);
    expect(messages[1].durationMs).toBe(1_000);
  });

  it('keeps a compaction row between the two assistant segments of one turn', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 5,
      hasEarlier: false,
      records: [
        record({ id: 'u1', role: 'user', turnID: 'u1', createdAt: 1_000, completedAt: 0, parts: [{ id: 'u1p', type: 'text', text: 'one' }] }),
        record({ id: 'a1', turnID: 'u1', createdAt: 1_100, completedAt: 1_500, parts: [{ id: 'a1p', type: 'text', text: 'before' }] }),
        record({ id: 'c1', role: 'compaction', summary: true, createdAt: 1_600, completedAt: 1_700, parts: [{ id: 'c1p', type: 'text', text: 'summary' }] }),
        record({ id: 'a2', turnID: 'u1', createdAt: 1_800, completedAt: 2_400, parts: [{ id: 'a2p', type: 'text', text: 'after' }] }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages.map((message) => message.type)).toEqual(['user', 'assistant', 'compaction', 'assistant']);
    expect(messages[1].durationMs).toBeUndefined();
    expect(messages[3].durationMs).toBe(1_400);
  });

  it('does not carry a prompt-less turn across a compaction into the next prompt', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 4,
      hasEarlier: false,
      records: [
        record({ id: 'u1', role: 'user', turnID: 'u1', createdAt: 1_000, completedAt: 0, parts: [{ id: 'u1p', type: 'text', text: 'one' }] }),
        record({ id: 'c1', role: 'compaction', summary: true, createdAt: 1_100, completedAt: 1_200, parts: [{ id: 'c1p', type: 'text', text: 'summary' }] }),
        record({ id: 'u2', role: 'user', turnID: 'u2', createdAt: 2_000, completedAt: 0, parts: [{ id: 'u2p', type: 'text', text: 'two' }] }),
        record({ id: 'a2', turnID: 'u2', createdAt: 2_100, completedAt: 2_500, parts: [{ id: 'a2p', type: 'text', text: 'answer' }] }),
      ],
    });

    const messages = messagesFromRecordDoc(doc);

    expect(messages.map((message) => message.type)).toEqual(['user', 'compaction', 'user', 'assistant']);
    expect(messages[3].durationMs).toBe(500);
  });

  it('is empty while the document has no rows', () => {
    const doc = new TranscriptDoc();
    expect(messagesFromRecordDoc(doc)).toEqual([]);
  });
});
