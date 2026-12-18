/**
 * One tab's record-level transcript document (protocol v1).
 *
 * <p>This is the id-keyed view of the conversation the host sends. It exists
 * beside the legacy `TabTranscript` while the transport is dual-written, so a
 * difference between the two is observable instead of silent. It never
 * replaces the legacy snapshot: `applyOpen` is an explicit reset, `applyStage`
 * only folds facts, and a stage that does not continue this document's
 * revision is rejected so the caller can ask for a fresh copy.</p>
 *
 * <p>Rows live at engine order (creation time, then arrival for ties). A stage
 * carries only the rows that changed, so nothing can rewrite the whole list.</p>
 */

export interface TranscriptPart {
  id?: string;
  type?: string;
  text?: string;
  thinking?: string;
  [key: string]: unknown;
}

export type TranscriptRecordStatus = 'streaming' | 'complete' | 'aborted' | 'error';

/** opencode's own compaction lifecycle facts, passed through verbatim. */
export interface TranscriptCompaction {
  status?: string;
  reason?: string;
  error?: string;
}

export interface TranscriptRecord {
  id: string;
  role: string;
  parentID?: string | null;
  /** Prompt identity shared by every assistant record of one user turn. */
  turnID?: string | null;
  turnId?: number | null;
  createdAt?: number | null;
  completedAt?: number | null;
  status?: TranscriptRecordStatus;
  model?: string | null;
  tokens?: unknown;
  cost?: number | null;
  summary?: boolean;
  agent?: string | null;
  /** Present only for compaction rows; copied from opencode, never inferred. */
  compaction?: TranscriptCompaction;
  parts?: TranscriptPart[] | null;
}

export type TranscriptStageOp =
  | { op: 'upsert'; record: TranscriptRecord }
  | { op: 'drop'; id: string }
  | { op: 'parts'; messageID: string; parts: TranscriptPart[] };

export interface TranscriptOpenPayload {
  engineEpoch?: string;
  tabEpoch?: number;
  revision: number;
  loadedFrom: number;
  hasEarlier: boolean;
  records: TranscriptRecord[];
  /** Correlates a full copy with the `transcript.request` that asked for it. */
  requestId?: string;
}

export type OpenOutcome = 'applied' | 'rejected';

export interface TranscriptStagePayload {
  engineEpoch?: string;
  tabEpoch?: number;
  baseRevision: number;
  revision: number;
  ops: TranscriptStageOp[];
}

export type StageOutcome = 'applied' | 'stale' | 'diverged';

function createdAtOf(record: TranscriptRecord): number {
  const value = record.createdAt;
  return typeof value === 'number' && value > 0 ? value : 0;
}

function mergeParts(current: TranscriptPart[], incoming: TranscriptPart[]): TranscriptPart[] {
  const next = current.slice();
  for (const part of incoming) {
    const id = typeof part.id === 'string' ? part.id : '';
    const index = id ? next.findIndex((candidate) => candidate.id === id) : -1;
    if (index >= 0) {
      next[index] = part;
    } else {
      next.push(part);
    }
  }
  return next;
}

export class TranscriptDoc {
  revision = 0;
  engineEpoch = '';
  tabEpoch = 0;
  loadedFrom = 0;
  hasEarlier = false;
  /**
   * True once the host has sent a full document for this tab.
   *
   * <p>A stage alone must never make the document the render source: a tab
   * opened from history has its rows in the host ledger, but until `open`
   * arrives the document is not known to cover the conversation.</p>
   */
  hasOpened = false;
  /** The in-flight `transcript.request`; null when nothing is awaited. */
  pendingRequestId: string | null = null;
  private order: string[] = [];
  private readonly byId = new Map<string, TranscriptRecord>();

  reset(): void {
    this.revision = 0;
    this.loadedFrom = 0;
    this.hasEarlier = false;
    this.hasOpened = false;
    this.pendingRequestId = null;
    this.order = [];
    this.byId.clear();
  }

  /** Mark that a full copy was requested, so a stale push cannot satisfy it. */
  beginOpenRequest(requestId: string): void {
    this.pendingRequestId = requestId;
  }

  /** Replace the document with the host's full copy. */
  applyOpen(payload: TranscriptOpenPayload): OpenOutcome {
    const revision = Number.isSafeInteger(payload?.revision) && payload.revision >= 0
      ? payload.revision : 0;
    const engineEpoch = typeof payload?.engineEpoch === 'string' ? payload.engineEpoch : '';
    const tabEpoch = Number.isSafeInteger(Number(payload?.tabEpoch)) ? Number(payload?.tabEpoch) : 0;
    const requestId = typeof payload?.requestId === 'string' && payload.requestId
      ? payload.requestId : null;

    if (requestId) {
      if (this.pendingRequestId !== null && requestId !== this.pendingRequestId) {
        return 'rejected';
      }
    } else if (this.hasOpened
      && engineEpoch === this.engineEpoch
      && tabEpoch === this.tabEpoch
      && revision < this.revision) {
      return 'rejected';
    }

    this.revision = revision;
    this.hasOpened = true;
    this.engineEpoch = engineEpoch;
    this.tabEpoch = tabEpoch;
    this.loadedFrom = Number.isSafeInteger(payload?.loadedFrom) ? payload.loadedFrom : 0;
    this.hasEarlier = payload?.hasEarlier === true;
    this.order = [];
    this.byId.clear();
    const records = Array.isArray(payload?.records) ? payload.records : [];
    for (const record of records) {
      if (!record || typeof record.id !== 'string' || !record.id) continue;
      if (this.byId.has(record.id)) continue;
      this.byId.set(record.id, record);
      this.order.push(record.id);
    }
    if (requestId && this.pendingRequestId === requestId) {
      this.pendingRequestId = null;
    }
    return 'applied';
  }

  /**
   * Apply a past page as its own frame.
   */
  applyPull(payload: TranscriptOpenPayload & { records?: TranscriptRecord[] }): void {
    if (!this.hasOpened) return;
    const records = Array.isArray(payload?.records) ? payload.records : [];
    const fresh: TranscriptRecord[] = [];
    for (const record of records) {
      if (!record || typeof record.id !== 'string' || !record.id) continue;
      if (this.byId.has(record.id)) continue;
      this.byId.set(record.id, record);
      fresh.push(record);
    }
    fresh.sort((a, b) => {
      const left = typeof a.createdAt === 'number' && a.createdAt > 0 ? a.createdAt : Number.MAX_SAFE_INTEGER;
      const right = typeof b.createdAt === 'number' && b.createdAt > 0 ? b.createdAt : Number.MAX_SAFE_INTEGER;
      return left - right;
    });
    this.order = [...fresh.map((record) => record.id), ...this.order];
    this.loadedFrom = Number.isSafeInteger(payload?.loadedFrom) ? payload.loadedFrom : this.loadedFrom;
    this.hasEarlier = payload?.hasEarlier === true;
    if (Number.isSafeInteger(payload?.revision)) {
      this.revision = Math.max(this.revision, payload.revision);
    }
  }

  /**
   * Fold a stage into the document.
   *
   * <p>`stale` means the host sent a frame this document has already passed;
   * `diverged` means the next revision is missing, so the caller must ask for
   * an open instead of guessing.</p>
   */
  applyStage(payload: TranscriptStagePayload): StageOutcome {
    const engineEpoch = typeof payload?.engineEpoch === 'string' ? payload.engineEpoch : '';
    const tabEpoch = Number.isSafeInteger(Number(payload?.tabEpoch)) ? Number(payload?.tabEpoch) : 0;
    if (!this.hasOpened || engineEpoch !== this.engineEpoch || tabEpoch !== this.tabEpoch) {
      return 'diverged';
    }
    const baseRevision = Number.isSafeInteger(payload?.baseRevision) ? payload.baseRevision : -1;
    const revision = Number.isSafeInteger(payload?.revision) ? payload.revision : -1;
    if (revision < 0) return 'diverged';
    if (revision < this.revision) return 'stale';
    if (baseRevision !== this.revision) return 'diverged';
    const ops = Array.isArray(payload?.ops) ? payload.ops : [];
    for (const op of ops) {
      if (!op || typeof op !== 'object') continue;
      if (op.op === 'upsert' && op.record && typeof op.record.id === 'string') {
        this.upsert(op.record);
      } else if (op.op === 'drop' && typeof op.id === 'string') {
        this.drop(op.id);
      } else if (op.op === 'parts' && typeof op.messageID === 'string' && Array.isArray(op.parts)) {
        const current = this.byId.get(op.messageID);
        if (current) {
          this.upsert({ ...current, parts: mergeParts(current.parts ?? [], op.parts) });
        }
      }
    }
    this.revision = revision;
    return 'applied';
  }

  get(id: string): TranscriptRecord | undefined {
    return this.byId.get(id);
  }

  ids(): string[] {
    return this.order.slice();
  }

  size(): number {
    return this.order.length;
  }

  isEmpty(): boolean {
    return this.order.length === 0;
  }

  records(): TranscriptRecord[] {
    return this.order.map((id) => this.byId.get(id)).filter((record): record is TranscriptRecord => Boolean(record));
  }

  private upsert(record: TranscriptRecord): void {
    const existing = this.byId.get(record.id);
    if (existing) {
      this.byId.set(record.id, {
        ...record,
        parts: record.parts == null ? existing.parts : record.parts,
      });
      return;
    }
    this.byId.set(record.id, record);
    this.insertInEngineOrder(record.id);
  }

  private drop(id: string): void {
    if (!this.byId.delete(id)) return;
    const index = this.order.indexOf(id);
    if (index >= 0) this.order.splice(index, 1);
  }

  private insertInEngineOrder(id: string): void {
    const record = this.byId.get(id);
    const created = record ? createdAtOf(record) : 0;
    if (created <= 0 || this.order.length === 0) {
      this.order.push(id);
      return;
    }
    let index = this.order.length;
    for (let i = this.order.length - 1; i >= 0; i -= 1) {
      const candidate = this.byId.get(this.order[i]);
      const candidateCreated = candidate ? createdAtOf(candidate) : 0;
      if (candidateCreated > 0 && candidateCreated <= created) {
        index = i + 1;
        break;
      }
      index = i;
    }
    this.order.splice(index, 0, id);
  }
}
