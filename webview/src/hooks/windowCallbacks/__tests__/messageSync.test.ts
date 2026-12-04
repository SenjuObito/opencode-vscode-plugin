import { describe, expect, it } from 'vitest';
import type { MutableRefObject } from 'react';
import type { ClaudeMessage } from '../../../types';
import {
  OPTIMISTIC_MESSAGE_TIME_WINDOW,
  getStreamEndHandlingMode,
  getRawUuid,
  getMessageTimestampMs,
  preserveMessageIdentity,
  stripDuplicateTrailingToolMessages,
  stripUuidFromRaw,
} from '../messageSync';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ref = <T>(value: T): MutableRefObject<T> => ({ current: value });

const findLastAssistantIndex = (msgs: ClaudeMessage[]): number =>
  msgs.reduce((acc, m, i) => (m.type === 'assistant' ? i : acc), -1);

const patchAssistantForStreaming = (msg: ClaudeMessage): ClaudeMessage => ({
  ...msg,
  isStreaming: true,
});

const makeMsg = (
  type: ClaudeMessage['type'],
  content: string,
  extra?: Partial<ClaudeMessage>,
): ClaudeMessage => ({
  type,
  content,
  timestamp: new Date().toISOString(),
  ...extra,
});

const makeUserMsg = (content: string, extra?: Partial<ClaudeMessage>) =>
  makeMsg('user', content, extra);

const makeAssistantMsg = (content: string, extra?: Partial<ClaudeMessage>) =>
  makeMsg('assistant', content, extra);

// ---------------------------------------------------------------------------
// getStreamEndHandlingMode
// ---------------------------------------------------------------------------

describe('getStreamEndHandlingMode', () => {
  it('uses full finalize when streaming is active', () => {
    expect(getStreamEndHandlingMode('codex', true, 0)).toBe('full');
  });

  it('uses full finalize when a turn id is still present', () => {
    expect(getStreamEndHandlingMode('codex', false, 7)).toBe('full');
  });

  it('uses minimal finalize for Codex when stream start was lost', () => {
    expect(getStreamEndHandlingMode('codex', false, 0)).toBe('minimal');
  });

  it('skips finalize for non-Codex providers when no stream is active', () => {
    expect(getStreamEndHandlingMode('claude', false, 0)).toBe('skip');
  });
});

// ---------------------------------------------------------------------------
// getMessageTimestampMs
// ---------------------------------------------------------------------------

describe('getMessageTimestampMs', () => {
  it('extracts timestamp from ISO string in raw.timestamp', () => {
    const isoTimestamp = '2024-01-01T10:00:00.000Z';
    const expectedMs = new Date(isoTimestamp).getTime();
    const msg: ClaudeMessage = {
      type: 'user',
      content: 'test',
      raw: { timestamp: isoTimestamp },
    };
    expect(getMessageTimestampMs(msg)).toBe(expectedMs);
  });

  it('extracts timestamp from number in raw.timestamp', () => {
    const msTimestamp = Date.now();
    const msg: ClaudeMessage = {
      type: 'user',
      content: 'test',
      raw: { timestamp: msTimestamp },
    };
    expect(getMessageTimestampMs(msg)).toBe(msTimestamp);
  });

  it('extracts timestamp from ISO string in message.timestamp', () => {
    const isoTimestamp = '2024-01-01T10:00:00.000Z';
    const expectedMs = new Date(isoTimestamp).getTime();
    const msg: ClaudeMessage = {
      type: 'user',
      content: 'test',
      timestamp: isoTimestamp,
    };
    expect(getMessageTimestampMs(msg)).toBe(expectedMs);
  });

  it('extracts timestamp from number in message.timestamp', () => {
    const msTimestamp = Date.now();
    const msg: ClaudeMessage = {
      type: 'user',
      content: 'test',
      timestamp: msTimestamp as unknown as string, // TypeScript type hack
    };
    expect(getMessageTimestampMs(msg)).toBe(msTimestamp);
  });

  it('prefers raw.timestamp over message.timestamp', () => {
    const rawTimestamp = Date.now();
    const msgTimestamp = rawTimestamp - 10000;
    const msg: ClaudeMessage = {
      type: 'user',
      content: 'test',
      timestamp: msgTimestamp as unknown as string,
      raw: { timestamp: rawTimestamp },
    };
    expect(getMessageTimestampMs(msg)).toBe(rawTimestamp);
  });

  it('returns undefined when no valid timestamp found', () => {
    const msg: ClaudeMessage = {
      type: 'user',
      content: 'test',
    };
    expect(getMessageTimestampMs(msg)).toBeUndefined();
  });

  it('returns undefined for invalid ISO string', () => {
    const msg: ClaudeMessage = {
      type: 'user',
      content: 'test',
      timestamp: 'invalid-date',
    };
    expect(getMessageTimestampMs(msg)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// getRawUuid
// ---------------------------------------------------------------------------

describe('getRawUuid', () => {
  it('returns undefined when msg is undefined', () => {
    expect(getRawUuid(undefined)).toBeUndefined();
  });

  it('returns undefined when msg has no raw field', () => {
    expect(getRawUuid(makeUserMsg('hello'))).toBeUndefined();
  });

  it('returns undefined when raw is a string (not an object)', () => {
    const msg: ClaudeMessage = { ...makeUserMsg('hello'), raw: 'plain-string' as any };
    expect(getRawUuid(msg)).toBeUndefined();
  });

  it('returns undefined when raw.uuid is not a string', () => {
    const msg: ClaudeMessage = { ...makeUserMsg('hello'), raw: { uuid: 42 } as any };
    expect(getRawUuid(msg)).toBeUndefined();
  });

  it('returns uuid string when present', () => {
    const msg: ClaudeMessage = { ...makeUserMsg('hello'), raw: { uuid: 'abc-123' } as any };
    expect(getRawUuid(msg)).toBe('abc-123');
  });
});

// ---------------------------------------------------------------------------
// stripUuidFromRaw
// ---------------------------------------------------------------------------

describe('stripUuidFromRaw', () => {
  it('returns null as-is', () => {
    expect(stripUuidFromRaw(null)).toBeNull();
  });

  it('returns undefined as-is', () => {
    expect(stripUuidFromRaw(undefined)).toBeUndefined();
  });

  it('returns string as-is', () => {
    expect(stripUuidFromRaw('plain')).toBe('plain');
  });

  it('returns object unchanged when uuid is absent', () => {
    const raw = { message: { content: 'hi' } };
    expect(stripUuidFromRaw(raw)).toBe(raw);
  });

  it('removes uuid from object and keeps all other properties', () => {
    const raw = { uuid: 'abc-123', message: 'content', extra: 42 };
    const result = stripUuidFromRaw(raw) as Record<string, unknown>;
    expect(result).not.toHaveProperty('uuid');
    expect(result.message).toBe('content');
    expect(result.extra).toBe(42);
  });
});

// ---------------------------------------------------------------------------
// preserveMessageIdentity
// ---------------------------------------------------------------------------

describe('preserveMessageIdentity', () => {
  it('returns nextMsg unchanged when prevMsg is undefined', () => {
    const next = makeUserMsg('hello');
    expect(preserveMessageIdentity(undefined, next)).toBe(next);
  });

  it('returns nextMsg unchanged when prevMsg has no timestamp', () => {
    const prev = { ...makeUserMsg('prev'), timestamp: undefined };
    const next = makeUserMsg('next');
    expect(preserveMessageIdentity(prev as ClaudeMessage, next)).toBe(next);
  });

  it('returns nextMsg unchanged when types differ', () => {
    const prev = makeUserMsg('prev');
    const next = makeAssistantMsg('next');
    expect(preserveMessageIdentity(prev, next)).toBe(next);
  });

  it('preserves prevMsg timestamp into nextMsg when they differ', () => {
    const prevTimestamp = '2024-01-01T00:00:00.000Z';
    const prev = makeUserMsg('prev', { timestamp: prevTimestamp });
    const next = makeUserMsg('next', { timestamp: '2024-02-01T00:00:00.000Z' });
    const result = preserveMessageIdentity(prev, next);
    expect(result.timestamp).toBe(prevTimestamp);
    expect(result.content).toBe('next');
  });

  it('returns same object reference when timestamps already match', () => {
    const ts = '2024-01-01T00:00:00.000Z';
    const prev = makeUserMsg('prev', { timestamp: ts });
    const next = makeUserMsg('next', { timestamp: ts });
    const result = preserveMessageIdentity(prev, next);
    expect(result.timestamp).toBe(ts);
  });

  it('strips uuid from nextMsg when prev has no uuid but next does', () => {
    const prev = makeUserMsg('prev');
    const next: ClaudeMessage = {
      ...makeUserMsg('next'),
      raw: { uuid: 'should-be-stripped', content: 'data' } as any,
    };
    const result = preserveMessageIdentity(prev, next);
    expect(getRawUuid(result)).toBeUndefined();
    expect((result.raw as any)?.content).toBe('data');
  });

  it('does not strip uuid when prev also has uuid', () => {
    const prevUuid = 'prev-uuid';
    const nextUuid = 'next-uuid';
    const prev: ClaudeMessage = {
      ...makeUserMsg('prev'),
      raw: { uuid: prevUuid } as any,
    };
    const next: ClaudeMessage = {
      ...makeUserMsg('next'),
      raw: { uuid: nextUuid } as any,
    };
    const result = preserveMessageIdentity(prev, next);
    // uuid is not stripped because prevUuid exists
    expect(getRawUuid(result)).toBe(nextUuid);
  });
});

// ---------------------------------------------------------------------------
// appendOptimisticMessageIfMissing
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// preserveLastAssistantIdentity
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// preserveStreamingAssistantContent
// ---------------------------------------------------------------------------



// ---------------------------------------------------------------------------
// preserveLastAssistantIdentity — turn ID guards
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// stripDuplicateTrailingToolMessages
// ---------------------------------------------------------------------------

describe('stripDuplicateTrailingToolMessages', () => {
  it('removes duplicated trailing tool-only messages in Codex snapshots', () => {
    const list = [
      makeAssistantMsg('', {
        raw: { message: { content: [{ type: 'tool_use', id: 'cmd-1', name: 'shell_command', input: { command: 'Get-ChildItem' } }] } } as any,
      }),
      makeUserMsg('', {
        raw: { message: { content: [{ type: 'tool_result', tool_use_id: 'cmd-1', content: 'ok' }] } } as any,
      }),
      makeAssistantMsg('done'),
      makeAssistantMsg('', {
        raw: { message: { content: [{ type: 'tool_use', id: 'cmd-1', name: 'shell_command', input: { command: 'Get-ChildItem' } }] } } as any,
      }),
      makeUserMsg('', {
        raw: { message: { content: [{ type: 'tool_result', tool_use_id: 'cmd-1', content: 'ok' }] } } as any,
      }),
    ];

    const result = stripDuplicateTrailingToolMessages(list, 'codex');
    expect(result).toHaveLength(3);
    expect(result[2].content).toBe('done');
  });

  it('keeps the first visible tool-only messages when there is no duplicate tail', () => {
    const list = [
      makeAssistantMsg('', {
        raw: { message: { content: [{ type: 'tool_use', id: 'spawn-1', name: 'spawn_agent', input: { agent_type: 'worker' } }] } } as any,
      }),
      makeUserMsg('', {
        raw: { message: { content: [{ type: 'tool_result', tool_use_id: 'spawn-1', content: 'subagent ok' }] } } as any,
      }),
    ];

    const result = stripDuplicateTrailingToolMessages(list, 'codex');
    expect(result).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// ensureStreamingAssistantInList — race condition & fallback
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// preserveStreamingAssistantContent — raw blocks protection
//
// Root cause being tested:
//   After Phase-1 fix, [MESSAGE] is no longer sent for pure-text streaming turns.
//   [USAGE] and other minor backend pushes still trigger updateMessages which
//   carries a *stale* raw snapshot (shorter text blocks than what segments have
//   already accumulated).  preserveStreamingAssistantContent guards .content
//   (the string), but NOT .raw.message.content blocks.  MarkdownBlock renders
//   from blocks, so a stale backend raw overwrites the streamed raw, producing
//   the "ABCDE → ABC → ABCDEF" flicker visible to users.
// ---------------------------------------------------------------------------

