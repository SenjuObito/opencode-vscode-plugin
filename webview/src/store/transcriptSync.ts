/**
 * The single entry point for asking the host for a transcript document.
 *
 * <p>Every `transcript.request` originates here. A view that activates a tab,
 * reloads, or sees a stage that does not continue its document calls one of
 * these helpers instead of sending the command itself. Keeping the request in
 * one place is what makes "one in-flight request per tab" and "the answer is
 * correlated by id" enforceable rather than a convention.</p>
 */

import { createTabRequestId, sendTabCommand } from '../utils/bridge';
import { getTabStore } from './tabStore';
import { TranscriptDoc } from './transcriptDoc';

/**
 * The tab's record document, created lazily: a tab record may predate the
 * document (a restored tab, or one created before the host sent its first
 * frame).
 */
export function transcriptDocFor(tabId: string | null | undefined): TranscriptDoc | null {
  if (!tabId) return null;
  const tab = getTabStore().findById(tabId);
  if (!tab) return null;
  if (!tab.recordDoc) {
    tab.recordDoc = new TranscriptDoc();
  }
  return tab.recordDoc;
}

/**
 * Ask the host for a full copy, recording the request id on the document so a
 * stale push cannot be mistaken for the answer.
 */
export function refreshTranscript(
  tabId: string | null | undefined,
  doc: TranscriptDoc | null | undefined,
): void {
  if (!tabId) return;
  const target = doc ?? transcriptDocFor(tabId);
  if (!target) return;
  const requestId = createTabRequestId();
  target.beginOpenRequest(requestId);
  sendTabCommand(tabId, 'transcript.request', {
    haveRevision: target.revision,
    haveEngineEpoch: target.engineEpoch,
    haveTabEpoch: target.tabEpoch,
    requestId,
  });
}

/**
 * Make sure the document has content, asking the host only when it does not.
 *
 * <p>A tab whose view was just activated normally holds a document already:
 * background frames are addressed by tab, so its content is current without a
 * request. Only a tab that has never received a full copy (a restored tab or
 * one created before the host pushed anything) needs one.</p>
 */
export function ensureTranscript(tabId: string | null | undefined): void {
  if (!tabId) return;
  const doc = transcriptDocFor(tabId);
  if (!doc || doc.hasOpened) return;
  refreshTranscript(tabId, doc);
}

/**
 * Whether a request is already in flight, so a diverged frame does not queue
 * a second one behind it.
 */
export function hasPendingTranscriptRequest(doc: TranscriptDoc): boolean {
  return doc.pendingRequestId !== null;
}
