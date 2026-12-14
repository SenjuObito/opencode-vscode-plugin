/**
 * One tab's publishing identity: address, session, incarnation and ledger.
 *
 * <p>A frame must never be assembled from separate mutable fields. A rebind
 * changes the session, the ledger and the epochs together, so a publisher that
 * reads them at different moments can address one tab while carrying another
 * tab's conversation. This immutable value is the only source a transcript or
 * snapshot frame reads — the coalescer holds it as a single field, and async
 * publishes capture it when they are scheduled.</p>
 */
import type { TranscriptLog } from './TranscriptLog';

export interface TabStreamRef {
	readonly tabId: string | null;
	readonly sessionId: string | null;
	readonly engineEpoch: string;
	readonly tabEpoch: number;
	readonly ledger: TranscriptLog | null;
}

export const EMPTY_TAB_STREAM_REF: TabStreamRef = Object.freeze({
	tabId: null,
	sessionId: null,
	engineEpoch: '',
	tabEpoch: 0,
	ledger: null,
});

export function withTabId(ref: TabStreamRef, tabId: string | null): TabStreamRef {
	return { ...ref, tabId };
}

export function withSessionId(ref: TabStreamRef, sessionId: string | null): TabStreamRef {
	return { ...ref, sessionId };
}

/**
 * Update the incarnation stamps. An omitted `tabEpoch` keeps the current one:
 * a session restart changes the engine incarnation, but the tab binding (and
 * therefore its epoch) is owned by the tab record and must not be reset to 0
 * here — that would make every following stage look divergent.
 */
export function withEpochs(
	ref: TabStreamRef,
	engineEpoch: string,
	tabEpoch?: number,
): TabStreamRef {
	return {
		...ref,
		engineEpoch: engineEpoch ?? '',
		tabEpoch: Number.isFinite(tabEpoch) ? (tabEpoch as number) : ref.tabEpoch,
	};
}

export function withLedger(ref: TabStreamRef, ledger: TranscriptLog | null): TabStreamRef {
	return { ...ref, ledger };
}
