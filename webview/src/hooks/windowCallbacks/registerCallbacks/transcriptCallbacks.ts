/**
 * Record-level transcript callbacks (protocol v1), dual-written beside the
 * legacy snapshot/tail during the migration.
 *
 * <p>Each tab owns one `TranscriptDoc`. A frame is addressed by tab, so a
 * background tab's document is updated without touching what is on screen. A
 * stage that does not continue the document is rejected, and the tab asks the
 * host for a full copy — the host never guesses what the view holds.</p>
 */

import type { HostEventEnvelope, HostEventPayload } from '../../../utils/hostEventTypes';
import { registerHostEvents } from '../../../utils/hostEventRegistry';
import { cardDebugLog, sendTabCommand } from '../../../utils/bridge';
import { owningTabIdForSession } from '../tabTransition';
import { getTabStore } from '../../../store/tabStore';
import { TranscriptDoc } from '../../../store/transcriptDoc';
import type { TranscriptOpenPayload, TranscriptStageOp } from '../../../store/transcriptDoc';

function parseJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || value.length === 0) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function resolveTabId(env?: HostEventEnvelope): string | null {
  const tabId = env?.tabId ?? null;
  if (tabId) return tabId;
  return owningTabIdForSession(env?.sessionId ?? null);
}

function docFor(tabId: string | null): TranscriptDoc | null {
  if (!tabId) return null;
  const tab = getTabStore().findById(tabId);
  if (!tab) return null;
  // Created lazily: a tab record may predate the document (a restored tab or
  // a tab created before the host sent its first frame).
  if (!tab.recordDoc) {
    tab.recordDoc = new TranscriptDoc();
  }
  return tab.recordDoc;
}

function legacyIdsOf(tabId: string | null): Set<string> {
  const ids = new Set<string>();
  if (!tabId) return ids;
  const messages = getTabStore().getTabMessages(tabId);
  for (const message of messages) {
    const raw = message?.raw as Record<string, unknown> | undefined;
    const id = typeof raw?.id === 'string' && raw.id
      ? raw.id
      : (typeof raw?.uuid === 'string' ? raw.uuid : undefined);
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * Report the ledger against the legacy list once per applied frame.
 *
 * <p>During the dual-write phase this is the only consumer: it proves the two
 * representations agree, without letting either drive the UI.</p>
 */
function reportDifference(tabId: string | null, doc: TranscriptDoc): void {
  const difference = doc.difference(legacyIdsOf(tabId));
  if (difference.missingInLegacy.length === 0 && difference.extraInLegacy.length === 0) {
    return;
  }
  cardDebugLog('[TranscriptDoc] difference', {
    tabId,
    revision: doc.revision,
    ledger: doc.size(),
    missingInLegacy: difference.missingInLegacy.slice(0, 5),
    extraInLegacy: difference.extraInLegacy.slice(0, 5),
  });
}

interface OpenChunkState {
  records: TranscriptOpenPayload['records'];
  total: number;
  revision: number;
  engineEpoch: string;
  tabEpoch: number;
  loadedFrom: number;
  hasEarlier: boolean;
}

const openChunks = new Map<string, OpenChunkState>();

export function registerTranscriptCallbacks(): void {
  const onTranscriptOpen = (payload: HostEventPayload | undefined, env?: HostEventEnvelope): void => {
    const tabId = resolveTabId(env);
    const doc = docFor(tabId);
    if (!doc) {
      cardDebugLog('[TranscriptDoc] open dropped: no tab owns', env?.tabId, env?.sessionId);
      return;
    }
    const revision = Number(payload?.revision);
    const loadedFrom = Number(payload?.loadedFrom);
    const hasEarlier = payload?.hasEarlier === true || payload?.hasEarlier === 'true';
    const records = parseJsonArray(payload?.records) as TranscriptOpenPayload['records'];
    const chunkTotal = Number(payload?.chunkTotal);
    const chunkIndex = Number(payload?.chunkIndex);
    if (Number.isSafeInteger(chunkTotal) && chunkTotal > 1 && tabId) {
      const engineEpoch = typeof payload?.engineEpoch === 'string' ? payload.engineEpoch : '';
      const tabEpoch = Number(payload?.tabEpoch);
      let acc = openChunks.get(tabId);
      if (!acc || acc.revision !== revision || acc.total !== chunkTotal || acc.engineEpoch !== engineEpoch) {
        acc = { records: [], total: chunkTotal, revision, engineEpoch, tabEpoch, loadedFrom, hasEarlier };
        openChunks.set(tabId, acc);
      }
      acc.records.push(...records);
      if (chunkIndex !== chunkTotal - 1) {
        return;
      }
      openChunks.delete(tabId);
      doc.applyOpen({
        engineEpoch: acc.engineEpoch,
        tabEpoch: acc.tabEpoch,
        revision: acc.revision,
        loadedFrom: acc.loadedFrom,
        hasEarlier: acc.hasEarlier,
        records: acc.records,
      });
      getTabStore().touchTab(tabId);
      reportDifference(tabId, doc);
      return;
    }
    doc.applyOpen({
      engineEpoch: typeof payload?.engineEpoch === 'string' ? payload.engineEpoch : '',
      tabEpoch: Number(payload?.tabEpoch),
      revision: Number.isSafeInteger(revision) ? revision : 0,
      loadedFrom: Number.isSafeInteger(loadedFrom) ? loadedFrom : 0,
      hasEarlier,
      records: records as TranscriptOpenPayload['records'],
    });
    cardDebugLog('[TranscriptDoc] open', { tabId, revision: doc.revision, records: doc.size() });
    if (tabId) getTabStore().touchTab(tabId);
    reportDifference(tabId, doc);
  };

  const onTranscriptStage = (payload: HostEventPayload | undefined, env?: HostEventEnvelope): void => {
    const tabId = resolveTabId(env);
    const doc = docFor(tabId);
    if (!doc) return;
    const baseRevision = Number(payload?.baseRevision);
    const revision = Number(payload?.revision);
    const ops = parseJsonArray(payload?.ops) as TranscriptStageOp[];
    const outcome = doc.applyStage({
      engineEpoch: typeof payload?.engineEpoch === 'string' ? payload.engineEpoch : '',
      tabEpoch: Number(payload?.tabEpoch),
      baseRevision: Number.isSafeInteger(baseRevision) ? baseRevision : -1,
      revision: Number.isSafeInteger(revision) ? revision : -1,
      ops,
    });
    if (outcome === 'diverged') {
      // The document is no longer contiguous: ask for a full copy instead of
      // applying half of a frame.
      cardDebugLog('[TranscriptDoc] diverged, requesting full copy', { tabId, have: doc.revision });
      if (tabId) {
        sendTabCommand(tabId, 'transcript.request', {
          haveRevision: doc.revision,
          haveEngineEpoch: doc.engineEpoch,
          haveTabEpoch: doc.tabEpoch,
        });
      }
      return;
    }
    if (outcome === 'stale') return;
    if (tabId) getTabStore().touchTab(tabId);
    reportDifference(tabId, doc);
  };

  const onTranscriptPull = (payload: HostEventPayload | undefined, env?: HostEventEnvelope): void => {
    const tabId = resolveTabId(env);
    const doc = docFor(tabId);
    if (!doc) return;
    const records = parseJsonArray(payload?.records) as TranscriptOpenPayload['records'];
    doc.applyPull({
      engineEpoch: typeof payload?.engineEpoch === 'string' ? payload.engineEpoch : '',
      tabEpoch: Number(payload?.tabEpoch),
      revision: Number(payload?.revision),
      loadedFrom: Number(payload?.loadedFrom),
      hasEarlier: payload?.hasEarlier === true || payload?.hasEarlier === 'true',
      records,
    });
    if (tabId) getTabStore().touchTab(tabId);
    reportDifference(tabId, doc);
  };

  registerHostEvents({
    'transcript.open': onTranscriptOpen,
    'transcript.stage': onTranscriptStage,
    'transcript.pull': onTranscriptPull,
  });
}
