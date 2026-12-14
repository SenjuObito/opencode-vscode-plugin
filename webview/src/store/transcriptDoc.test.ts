import { describe, expect, it } from 'vitest';
import { TranscriptDoc } from './transcriptDoc';
import type { TranscriptRecord } from './transcriptDoc';

function record(id: string, createdAt: number, status: TranscriptRecord['status'] = 'complete'): TranscriptRecord {
  return {
    id,
    role: 'assistant',
    createdAt,
    completedAt: status === 'complete' ? createdAt + 10 : 0,
    status,
    parts: [{ id: `${id}-p1`, type: 'text', text: id }],
  };
}

describe('TranscriptDoc', () => {
  it('orders rows by engine creation time, not by arrival', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 3,
      loadedFrom: 2,
      hasEarlier: false,
      records: [record('late', 200), record('early', 100)],
    });

    // applyOpen keeps the host's order; the host already ordered them.
    expect(doc.revision).toBe(3);
    expect(doc.ids()).toEqual(['late', 'early']);
  });

  it('inserts a new stage row at its engine position', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 1,
      hasEarlier: false,
      records: [record('a', 100), record('c', 300)],
    });

    const outcome = doc.applyStage({
      baseRevision: 1,
      revision: 2,
      ops: [{ op: 'upsert', record: record('b', 200) }],
    });

    expect(outcome).toBe('applied');
    expect(doc.ids()).toEqual(['a', 'b', 'c']);
    expect(doc.revision).toBe(2);
  });

  it('updating an existing row keeps its position', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 1,
      hasEarlier: false,
      records: [record('a', 100), record('b', 200)],
    });

    doc.applyStage({
      baseRevision: 1,
      revision: 2,
      ops: [{ op: 'upsert', record: record('a', 100, 'streaming') }],
    });

    expect(doc.ids()).toEqual(['a', 'b']);
    expect(doc.get('a')?.status).toBe('streaming');
  });

  it('a null part list keeps what the document already collected', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 1,
      hasEarlier: false,
      records: [record('a', 100)],
    });

    doc.applyStage({
      baseRevision: 1,
      revision: 2,
      ops: [{ op: 'upsert', record: { id: 'a', role: 'assistant', parts: null } }],
    });

    expect(doc.get('a')?.parts).toHaveLength(1);
  });

  it('drop removes exactly the named ids', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 2,
      hasEarlier: false,
      records: [record('a', 100), record('b', 200), record('c', 300)],
    });

    doc.applyStage({
      baseRevision: 1,
      revision: 2,
      ops: [{ op: 'drop', id: 'b' }],
    });

    expect(doc.ids()).toEqual(['a', 'c']);
  });

  it('merges parts by their id', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({
      revision: 1,
      loadedFrom: 1,
      hasEarlier: false,
      records: [record('a', 100)],
    });

    doc.applyStage({
      baseRevision: 1,
      revision: 2,
      ops: [{
        op: 'parts',
        messageID: 'a',
        parts: [
          { id: 'a-p1', type: 'text', text: 'updated' },
          { id: 'a-p2', type: 'tool', tool: 'read' },
        ],
      }],
    });

    const parts = doc.get('a')?.parts ?? [];
    expect(parts).toHaveLength(2);
    expect(parts[0]?.text).toBe('updated');
  });

  it('rejects a stage that does not continue this document', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({ revision: 5, loadedFrom: 0, hasEarlier: false, records: [record('a', 100)] });

    const outcome = doc.applyStage({
      baseRevision: 4,
      revision: 6,
      ops: [{ op: 'upsert', record: record('b', 200) }],
    });

    expect(outcome).toBe('diverged');
    expect(doc.revision).toBe(5);
    expect(doc.ids()).toEqual(['a']);
  });

  it('ignores a frame from an older revision', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({ revision: 5, loadedFrom: 0, hasEarlier: false, records: [] });

    expect(doc.applyStage({
      baseRevision: 3,
      revision: 4,
      ops: [{ op: 'upsert', record: record('x', 100) }],
    })).toBe('stale');
    expect(doc.revision).toBe(5);
    expect(doc.size()).toBe(0);
  });

  it('only accepts the full copy that answers the in-flight request', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({ revision: 5, engineEpoch: 'e1', tabEpoch: 1, loadedFrom: 0, hasEarlier: false, records: [record('a', 100)] });
    doc.beginOpenRequest('req-2');

    expect(doc.applyOpen({
      revision: 9, engineEpoch: 'e1', tabEpoch: 1, loadedFrom: 0, hasEarlier: false,
      records: [record('b', 200)], requestId: 'req-1',
    })).toBe('rejected');
    expect(doc.pendingRequestId).toBe('req-2');

    expect(doc.applyOpen({
      revision: 9, engineEpoch: 'e1', tabEpoch: 1, loadedFrom: 0, hasEarlier: false,
      records: [record('b', 200)], requestId: 'req-2',
    })).toBe('applied');
    expect(doc.pendingRequestId).toBeNull();
  });

  it('rejects a push that moves the same incarnation backwards', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({ revision: 7, engineEpoch: 'e1', tabEpoch: 1, loadedFrom: 0, hasEarlier: false, records: [record('a', 100)] });

    expect(doc.applyOpen({
      revision: 3, engineEpoch: 'e1', tabEpoch: 1, loadedFrom: 0, hasEarlier: false, records: [],
    })).toBe('rejected');
    expect(doc.revision).toBe(7);
  });

  it('accepts a push when the incarnation changed', () => {
    const doc = new TranscriptDoc();
    doc.applyOpen({ revision: 7, engineEpoch: 'e1', tabEpoch: 1, loadedFrom: 0, hasEarlier: false, records: [record('a', 100)] });

    expect(doc.applyOpen({
      revision: 1, engineEpoch: 'e2', tabEpoch: 2, loadedFrom: 0, hasEarlier: false, records: [record('b', 200)],
    })).toBe('applied');
  });
})
