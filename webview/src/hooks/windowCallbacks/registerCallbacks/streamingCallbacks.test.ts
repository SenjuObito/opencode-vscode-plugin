/**
 * streamingCallbacks.test.ts
 *
 * onStreamStart bubble routing:
 * - a still-streaming assistant from an OLDER turn (dropped onStreamEnd) is
 *   finalized and new deltas land on a fresh bubble;
 * - a replay start REUSES the last assistant bubble — the stale-bubble
 *   finalize must not hijack that path (it would strand the replayed turn's
 *   earlier content in a duplicate bubble);
 * - the normal path appends a fresh streaming bubble.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { registerStreamingCallbacks } from './streamingCallbacks';
import { endTransition } from '../tabTransition';
import type { UseWindowCallbacksOptions } from '../../useWindowCallbacks';
import type { ClaudeMessage } from '../../../types';
import { getTabStore } from '../../../store/tabStore';
import { resetTranscripts } from '../../../test/transcriptHarness';

type Ref<T> = { current: T };
const ref = <T,>(value: T): Ref<T> => ({ current: value });

function createHarness(initialMessages: ClaudeMessage[], turnIdCounter: number) {
  resetTranscripts();
  getTabStore().mutateActiveTranscript((transcript) => {
    transcript.clear();
    transcript.applySnapshot(initialMessages);
  });

  const refs = {
    streamingContentRef: ref(''),
    streamingThinkingRef: ref(''),
    isStreamingRef: ref(false),
    useBackendStreamingRenderRef: ref(false),
    autoExpandedThinkingKeysRef: ref(new Set<string>()),
    streamingMessageIndexRef: ref(-1),
    streamingTurnIdRef: ref(-1),
    turnIdCounterRef: ref(turnIdCounter),
    lastContentUpdateRef: ref(0),
    contentUpdateTimeoutRef: ref<number | null>(null),
    lastThinkingUpdateRef: ref(0),
    thinkingUpdateTimeoutRef: ref<number | null>(null),
    currentProviderRef: ref('claude'),
  };

  const options = {
    ...refs,
    setStreamingActive: () => {},
    setLoading: () => {},
    setLoadingStartTime: () => {},
    setIsThinking: () => {},
    setExpandedThinking: () => {},
    getOrCreateStreamingAssistantIndex: () => -1,
    patchAssistantForStreaming: (message: ClaudeMessage) => message,
  } as unknown as UseWindowCallbacksOptions;

  registerStreamingCallbacks(options);
  return { refs, getMessages: () => getTabStore().getActiveTabMessages() };
}


describe('onStreamEnd finalizes dangling tool_use when the turn never streamed', () => {
  beforeEach(() => {
    endTransition('tab-active');
    window.__deniedToolIds = undefined;
  });

  afterEach(() => {
    if (window.__stallWatchdogInterval != null) {
      clearInterval(window.__stallWatchdogInterval);
      window.__stallWatchdogInterval = null;
    }
    window.__deniedToolIds = undefined;
  });

  const assistantWithToolUse = (id: string): ClaudeMessage => ({
    type: 'assistant',
    content: '',
    raw: { message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } }] } },
  });

  it('marks an unresolved tool_use as denied on a non-streaming/error turn (skip mode)', () => {
    // Reproduces "API request failed but the last tool just spins": the turn
    // never streamed (isStreaming=false, turnId=-1 → skip mode), an assistant
    // emitted a tool_use, and the error arrives before any tool_result. The
    // tool must be marked denied so it stops spinning.
    const { getMessages } = createHarness(
      [{ type: 'user', content: 'run ls' }, assistantWithToolUse('tool-1')],
      0,
    );

    // No onStreamStart happened; streaming refs are at their idle defaults.
    window.onStreamEnd!();

    expect(window.__deniedToolIds).toBeDefined();
    expect(window.__deniedToolIds!.has('tool-1')).toBe(true);
    // The list gets a new reference so the denied tool card re-renders.
    expect(getMessages()).toHaveLength(2);
  });

  it('is a no-op when the tool_use already has a matching tool_result', () => {
    const { getMessages } = createHarness(
      [
        { type: 'user', content: 'run ls' },
        assistantWithToolUse('tool-2'),
        {
          type: 'user',
          content: '[tool_result]',
          raw: { message: { content: [{ type: 'tool_result', tool_use_id: 'tool-2', content: 'ok' }] } },
        },
      ],
      0,
    );
    const before = getMessages();

    window.onStreamEnd!();

    // Nothing dangling → no id denied, and the list reference is unchanged.
    expect(window.__deniedToolIds?.has('tool-2') ?? false).toBe(false);
    expect(getMessages()).toBe(before);
  });
});
