import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TranscriptDoc } from './transcriptDoc';

const sendTabCommand = vi.fn();
let tab: { id: string; recordDoc: TranscriptDoc | null } | null = null;

vi.mock('../utils/bridge', () => ({
  createTabRequestId: () => 'req-1',
  sendTabCommand: (...args: unknown[]) => sendTabCommand(...args),
}));

vi.mock('./tabStore', () => ({
  getTabStore: () => ({
    findById: (id: string) => (tab && tab.id === id ? tab : null),
  }),
}));

const { ensureTranscript, refreshTranscript, transcriptDocFor } = await import('./transcriptSync');

describe('transcriptSync', () => {
  beforeEach(() => {
    sendTabCommand.mockClear();
    tab = { id: 'tab-a', recordDoc: null };
  });

  it('creates a missing document lazily', () => {
    const doc = transcriptDocFor('tab-a');
    expect(doc).not.toBeNull();
    expect(tab?.recordDoc).toBe(doc);
    expect(transcriptDocFor(null)).toBeNull();
    expect(transcriptDocFor('tab-missing')).toBeNull();
  });

  it('requests a full copy for a tab that has never opened a document', () => {
    ensureTranscript('tab-a');

    expect(sendTabCommand).toHaveBeenCalledTimes(1);
    expect(sendTabCommand.mock.calls[0][0]).toBe('tab-a');
    expect(sendTabCommand.mock.calls[0][1]).toBe('transcript.request');
    expect(sendTabCommand.mock.calls[0][2]).toMatchObject({ requestId: 'req-1' });
    expect(tab?.recordDoc?.pendingRequestId).toBe('req-1');
  });

  it('asks nothing when the tab already holds a document', () => {
    const doc = transcriptDocFor('tab-a');
    doc?.applyOpen({ revision: 3, loadedFrom: 0, hasEarlier: false, records: [] });

    ensureTranscript('tab-a');

    expect(sendTabCommand).not.toHaveBeenCalled();
  });

  it('forces a request when the caller knows the document is stale', () => {
    const doc = transcriptDocFor('tab-a');
    doc?.applyOpen({ revision: 3, loadedFrom: 0, hasEarlier: false, records: [] });

    refreshTranscript('tab-a', doc);

    expect(sendTabCommand).toHaveBeenCalledTimes(1);
    expect(sendTabCommand.mock.calls[0][2]).toMatchObject({ haveRevision: 3, requestId: 'req-1' });
  });
});
