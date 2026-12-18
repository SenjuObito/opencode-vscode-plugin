/**
 * One tab's record ledger (transcript protocol v1), host side.
 *
 * <p>Id-keyed row table plus a version. The only writes are upsert / merge /
 * append / remove / prepend: there is deliberately no "replace the list"
 * operation, so a lossy server page can never overwrite it. Order is the
 * engine's creation order, not arrival order.</p>
 */

export interface TranscriptPart {
	id?: string;
	type?: string;
	text?: string;
	messageID?: string;
	callID?: string;
	tool?: string;
	state?: Record<string, unknown>;
	mime?: string;
	filename?: string;
	url?: string;
	[key: string]: unknown;
}

/**
 * The engine's own compaction lifecycle facts.
 *
 * <p>These values are passed through from opencode
 * (`Session.Message.Compaction.status` / `reason` / `error`); they are not
 * derived from message timing or other records. A compaction row's generic
 * `status` is only a transport detail for the renderer and must never be used
 * to guess this lifecycle.</p>
 */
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
	turnId?: number;
	createdAt: number;
	completedAt: number;
	status: 'streaming' | 'complete' | 'aborted' | 'error';
	model?: string | null;
	tokens?: Record<string, unknown> | null;
	cost?: number | null;
	summary?: boolean;
	agent?: string | null;
	/** Present only for compaction rows; copied verbatim from opencode. */
	compaction?: TranscriptCompaction;
	parts: TranscriptPart[];
}

export interface TranscriptChanges {
	baseRevision: number;
	revision: number;
	upserts: TranscriptRecord[];
	removed: string[];
}

function textOf(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

/** Part id of the host's provisional prompt text, replaced by engine parts. */
const SYNTHETIC_PROMPT_PART_ID = 'user-prompt';

function numberOf(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Whether an engine message is a compaction row (v1 and v2 shapes). */
function isCompactionInfo(info: Record<string, unknown>): boolean {
	return info.role === 'compaction'
		|| info.type === 'compaction'
		|| info.isCompactSummary === true
		|| info.mode === 'compaction'
		|| info.agent === 'compaction'
		|| (info.summary === true && (info.role === 'assistant' || !info.role));
}

/** opencode's compaction status, preserved as-is. */
function compactionStatusOf(info: Record<string, unknown>): string {
	if (typeof info.status === 'string' && info.status) {
		return info.status;
	}
	// `compactionStatus` is core's normalization of the same engine field. It is
	// only used when the raw field is absent (v1 compatibility); v2 always
	// carries `status`.
	return typeof info.compactionStatus === 'string' ? info.compactionStatus : '';
}

function compactionReasonOf(info: Record<string, unknown>): string {
	if (typeof info.reason === 'string' && info.reason) {
		return info.reason;
	}
	return typeof info.compactionReason === 'string' ? info.compactionReason : '';
}

function compactionErrorText(value: unknown): string {
	if (typeof value === 'string') {
		return value.trim();
	}
	if (value && typeof value === 'object') {
		const message = (value as Record<string, unknown>).message;
		if (typeof message === 'string') {
			return message.trim();
		}
	}
	return '';
}

function recordFromEngineEntry(entry: Record<string, unknown> | null | undefined): TranscriptRecord | null {
	if (!entry) {
		return null;
	}
	const info = entry.info && typeof entry.info === 'object'
		? entry.info as Record<string, unknown>
		: {};
	const id = textOf(info.id);
	if (!id) {
		return null;
	}
	const time = info.time && typeof info.time === 'object'
		? info.time as Record<string, unknown>
		: {};
	const created = numberOf(time.created);
	const completed = numberOf(time.completed);
	const parts = Array.isArray(entry.parts) ? entry.parts as TranscriptPart[] : [];
	const rawRole = textOf(info.role) || textOf(info.type);
	const role = rawRole === 'shell' ? 'user' : rawRole;
	const compaction = isCompactionInfo(info);
	const engineCompactionStatus = compaction ? compactionStatusOf(info) : '';
	const status: TranscriptRecord['status'] = compaction
		// opencode owns this lifecycle. `time.completed` does not exist on
		// compaction rows, so it must never decide whether one is finished.
		// A persisted row without a status is a v1-style finished summary; v2
		// always sends `status`, including `running`.
		? (engineCompactionStatus === 'running' || engineCompactionStatus === 'in_progress'
			? 'streaming'
			: engineCompactionStatus === 'failed' ? 'error' : 'complete')
		: (completed > 0 ? 'complete' : 'streaming');
	return {
		id,
		role,
		parentID: typeof info.parentID === 'string' ? info.parentID : null,
		turnID: typeof info.turnID === 'string' ? info.turnID : null,
		createdAt: created,
		completedAt: completed,
		status,
		model: typeof info.modelID === 'string' ? info.modelID : null,
		tokens: info.tokens && typeof info.tokens === 'object'
			? info.tokens as Record<string, unknown>
			: null,
		cost: typeof info.cost === 'number' ? info.cost : null,
		summary: compaction || info.summary === true,
		agent: typeof info.agent === 'string' ? info.agent : null,
		...(compaction
			? {
				compaction: {
					...(engineCompactionStatus ? { status: engineCompactionStatus } : {}),
					...(compactionReasonOf(info) ? { reason: compactionReasonOf(info) } : {}),
					...(compactionErrorText(info.error) ? { error: compactionErrorText(info.error) } : {}),
				},
			}
			: {}),
		parts: parts.map((part) => ({ ...part })),
	};
}

export class TranscriptLog {
	private readonly byId = new Map<string, TranscriptRecord>();
	private order: string[] = [];
	private readonly dirtyUpserts = new Set<string>();
	private readonly dirtyRemovals = new Set<string>();
	private fullReloadPending = true;
	/**
	 * Prompt rows the host wrote before the engine named them.
	 *
	 * <p>Chat is serial per tab, so the oldest unconfirmed prompt pairs with the
	 * next engine user record. The queue is identity, not text.</p>
	 */
	private readonly pendingPromptIds: string[] = [];
	/**
	 * Exact send request -> provisional prompt row. The daemon names this link
	 * on `[TURN_START]`; the array above remains only for the legacy engine
	 * echo and is never used to guess a v2 prompt.
	 */
	private readonly pendingPromptByRequestId = new Map<string, string>();
	/**
	 * Turns the engine has started but not settled yet.
	 *
	 * <p>A record's own `status` only says that one engine message finished, not
	 * that the prompt turn is over. While a turn is open, its assistant rows are
	 * kept `streaming` so the view cannot project a final duration from an
	 * intermediate tool step.</p>
	 */
	private readonly openTurns = new Set<string>();
	private pendingPull: TranscriptRecord[] | null = null;
	private revisionValue = 0;
	private deliveredRevision = 0;
	private loadedFromValue = 0;
	private hasEarlierValue = false;

	revision(): number {
		return this.revisionValue;
	}

	size(): number {
		return this.order.length;
	}

	/**
	 * Mark one prompt turn as open. Its assistant rows stay `streaming` even if
	 * the engine finishes an intermediate message first.
	 */
	beginTurn(turnID: string | null | undefined): void {
		const id = textOf(turnID);
		if (id) {
			this.openTurns.add(id);
		}
	}

	/**
	 * Settle a prompt turn and write its terminal status/time into every
	 * assistant row that belongs to it.
	 *
	 * <p>This is the host-side fact the view projects its duration from. A
	 * missing `turnID` falls back to the last still-streaming assistant row so
	 * engines that do not emit `[TURN_START]` settle on their own stream end.</p>
	 */
	settleTurn(
		turnID: string | null | undefined,
		status: TranscriptRecord['status'],
		completedAt: number,
	): void {
		let target = textOf(turnID);
		if (!target) {
			for (let i = this.order.length - 1; i >= 0; i -= 1) {
				const record = this.byId.get(this.order[i]);
				if (record?.role === 'assistant' && record.status === 'streaming') {
					target = textOf(record.turnID) || record.id;
					break;
				}
			}
		}
		if (!target) {
			return;
		}

		const endAt = Math.max(0, completedAt);
		let changed = false;
		for (const id of this.order) {
			const record = this.byId.get(id);
			if (!record || record.role !== 'assistant') {
				continue;
			}
			const ownsTurn = record.turnID === target
				|| record.id === target
				|| (typeof record.turnId === 'number' && String(record.turnId) === target);
			if (!ownsTurn) {
				continue;
			}
			if (record.turnID) {
				this.openTurns.delete(record.turnID);
			}
			let recordChanged = false;
			if (record.status === 'streaming'
				|| (status === 'aborted' && record.status !== 'aborted')
				|| (status === 'error' && record.status !== 'error')) {
				record.status = status;
				recordChanged = true;
			}
			if (record.completedAt === 0 && endAt > 0) {
				record.completedAt = endAt;
				recordChanged = true;
			}
			if (!recordChanged) {
				continue;
			}
			this.dirtyRemovals.delete(id);
			this.dirtyUpserts.add(id);
			changed = true;
		}
		this.openTurns.delete(target);
		if (changed) {
			this.revisionValue += 1;
		}
	}

	loadedFrom(): number {
		return this.loadedFromValue;
	}

	hasEarlier(): boolean {
		return this.hasEarlierValue;
	}

	ids(): string[] {
		return this.order.slice();
	}

	records(): TranscriptRecord[] {
		return this.order
			.map((id) => this.byId.get(id))
			.filter((record): record is TranscriptRecord => Boolean(record))
			.map((record) => ({ ...record, parts: record.parts.map((part) => ({ ...part })) }));
	}

	get(id: string): TranscriptRecord | undefined {
		return this.byId.get(id);
	}

	/** Write a prompt row before the engine names it. */
	beginPendingUserMessage(id: string, content: string, requestId?: string | null): void {
		if (!id) {
			return;
		}
		this.pendingPromptIds.push(id);
		if (requestId) {
			this.pendingPromptByRequestId.set(requestId, id);
		}
		this.upsertUserMessage(id, content);
	}

	/**
	 * Alias the daemon's control-plane request id to the prompt row written by
	 * the host. The webview request id and the daemon request id are different
	 * allocations; `[TURN_START]` carries the latter. The host may pass either
	 * its request id or the prompt row's id.
	 */
	aliasPendingRequest(daemonRequestId: string, hostRequestId: string): void {
		if (!daemonRequestId || !hostRequestId) {
			return;
		}
		const pendingId = this.pendingPromptByRequestId.get(hostRequestId)
			?? (this.byId.has(hostRequestId) ? hostRequestId : `local-${hostRequestId}`);
		if (this.byId.has(pendingId)) {
			this.pendingPromptByRequestId.set(daemonRequestId, pendingId);
		}
	}

	/**
	 * The daemon named the prompt's turn before the engine answered.
	 *
	 * <p>The host owns the prompt row; this moves that row's identity to the
	 * engine id while preserving its parts and timestamps. No second user
	 * record is created and no send-order guessing is involved.</p>
	 */
	adoptPendingUserMessage(requestId: string, turnID: string): boolean {
		if (!requestId || !turnID) {
			return false;
		}
		let pendingId = this.pendingPromptByRequestId.get(requestId);
		this.pendingPromptByRequestId.delete(requestId);
		if (!pendingId) {
			pendingId = `local-${requestId}`;
		}
		const pending = this.byId.get(pendingId);
		if (!pending) {
			return false;
		}
		// Remove every alias pointing at this row (daemon id and host id).
		for (const [key, value] of this.pendingPromptByRequestId) {
			if (value === pendingId) {
				this.pendingPromptByRequestId.delete(key);
			}
		}
		const index = this.pendingPromptIds.indexOf(pendingId);
		if (index >= 0) {
			this.pendingPromptIds.splice(index, 1);
		}
		if (pendingId === turnID) {
			this.upsert({ id: turnID, role: 'user', turnID, status: 'complete' });
			return true;
		}
		if (this.byId.has(turnID)) {
			this.remove([pendingId]);
			return true;
		}
		const adopted: TranscriptRecord = {
			...pending,
			id: turnID,
			role: 'user',
			turnID,
			status: 'complete',
			parts: pending.parts.map((part) => ({ ...part })),
		};
		this.remove([pendingId]);
		this.upsert(adopted);
		return true;
	}

	/** The engine echoed a user record: retire the oldest host prompt row. */
	confirmPendingUserMessage(engineId: string): void {
		if (!engineId || this.pendingPromptIds.length === 0) {
			return;
		}
		if (this.byId.has(engineId)) {
			return;
		}
		const pendingId = this.pendingPromptIds.shift();
		if (!pendingId || pendingId === engineId) {
			return;
		}
		for (const [requestId, value] of this.pendingPromptByRequestId) {
			if (value === pendingId) {
				this.pendingPromptByRequestId.delete(requestId);
			}
		}
		this.remove([pendingId]);
	}

	upsertUserMessage(id: string, content: string): void {
		if (!id) {
			return;
		}
		this.upsert({
			id,
			role: 'user',
			status: 'complete',
			createdAt: Date.now(),
			completedAt: 0,
			parts: [{ id: SYNTHETIC_PROMPT_PART_ID, type: 'text', text: content ?? '' }],
		});
	}

	upsert(record: Partial<TranscriptRecord> & { id?: string }): void {
		const id = textOf(record?.id);
		if (!id) {
			return;
		}
		const existing = this.byId.get(id);
		const turnID = textOf(record.turnID) || existing?.turnID || '';
		const role = textOf(record.role) || existing?.role || '';
		const openAssistant = role === 'assistant' && Boolean(turnID) && this.openTurns.has(turnID);
		// One engine message finishing is not one prompt turn finishing. While
		// the turn is open, keep its assistant rows streaming so the view never
		// projects a final duration from an intermediate tool step.
		const header = openAssistant
			? { ...record, status: 'streaming' as const, completedAt: 0 }
			: record;
		if (existing) {
			if (openAssistant) {
				existing.status = 'streaming';
				existing.completedAt = 0;
			}
			applyHeader(existing, header);
		} else {
			const fresh: TranscriptRecord = {
				id,
				role: textOf(header.role),
				parentID: typeof header.parentID === 'string' ? header.parentID : null,
				turnID: typeof header.turnID === 'string' ? header.turnID : null,
				turnId: typeof header.turnId === 'number' ? header.turnId : undefined,
				createdAt: numberOf(header.createdAt),
				completedAt: numberOf(header.completedAt),
				status: normalizeStatus(header.status),
				model: typeof record.model === 'string' ? record.model : null,
				tokens: record.tokens && typeof record.tokens === 'object'
					? record.tokens as Record<string, unknown>
					: null,
				cost: typeof record.cost === 'number' ? record.cost : null,
				summary: record.summary === true,
				agent: typeof record.agent === 'string' ? record.agent : null,
				...(header.compaction && typeof header.compaction === 'object'
					? { compaction: { ...header.compaction } }
					: {}),
				parts: [],
			};
			if (Array.isArray(record.parts)) {
				for (const part of record.parts) {
					fresh.parts.push({ ...part });
				}
			}
			this.byId.set(id, fresh);
			this.insertInEngineOrder(fresh);
		}
		this.dirtyRemovals.delete(id);
		this.dirtyUpserts.add(id);
		this.revisionValue += 1;
	}

	mergePart(messageId: string, part: TranscriptPart | null | undefined): void {
		if (!messageId || !part) {
			return;
		}
		const record = this.ensureRecord(messageId);
		mergePartInto(record, part);
		this.dirtyRemovals.delete(messageId);
		this.dirtyUpserts.add(messageId);
		this.revisionValue += 1;
	}

	appendDelta(messageId: string, partId: string | null, kind: string, text: string): void {
		if (!messageId || !text) {
			return;
		}
		const record = this.ensureRecord(messageId);
		appendDeltaInto(record, partId, kind, text);
		this.dirtyRemovals.delete(messageId);
		this.dirtyUpserts.add(messageId);
		this.revisionValue += 1;
	}

	remove(ids: Iterable<string>): void {
		let changed = false;
		for (const id of ids) {
			if (!this.byId.delete(id)) {
				continue;
			}
			const index = this.order.indexOf(id);
			if (index >= 0) {
				this.order.splice(index, 1);
			}
			this.dirtyUpserts.delete(id);
			this.dirtyRemovals.add(id);
			changed = true;
		}
		if (changed) {
			this.revisionValue += 1;
		}
	}

	/**
	 * Drop a revert boundary and every record after it.
	 *
	 * The engine deletes the reverted tail when a staged v2 revert is committed
	 * or when a v1 prompt starts. Applying that fact only to the legacy message
	 * list leaves the ledger (the view's render source) holding the voided
	 * rows, so clearing the boundary makes the old cards reappear. A boundary
	 * that is not in this ledger is a no-op: the authoritative message.removed
	 * or a full document will correct the view.
	 */
	trimFrom(boundaryId: string): boolean {
		if (!boundaryId) {
			return false;
		}
		const index = this.order.indexOf(boundaryId);
		if (index < 0) {
			return false;
		}
		this.remove(this.order.slice(index));
		return true;
	}

	/** Seed the ledger from a cold history page (engine entries). */
	resetFromEngineEntries(entries: Array<Record<string, unknown>> | null | undefined, earlier: boolean): void {
		this.byId.clear();
		this.order = [];
		this.dirtyUpserts.clear();
		this.dirtyRemovals.clear();
		this.pendingPromptIds.length = 0;
		this.pendingPromptByRequestId.clear();
		this.openTurns.clear();
		this.loadedFromValue = 0;
		const parsed: TranscriptRecord[] = [];
		for (const entry of entries ?? []) {
			const record = recordFromEngineEntry(entry);
			if (!record || this.byId.has(record.id)) {
				continue;
			}
			this.byId.set(record.id, record);
			parsed.push(record);
		}
		parsed.sort((a, b) => {
			const left = a.createdAt > 0 ? a.createdAt : Number.MAX_SAFE_INTEGER;
			const right = b.createdAt > 0 ? b.createdAt : Number.MAX_SAFE_INTEGER;
			return left - right;
		});
		applyTurnIDs(parsed);
		this.order = parsed.map((record) => record.id);
		this.loadedFromValue = this.order.length;
		this.hasEarlierValue = earlier;
		this.fullReloadPending = true;
		this.revisionValue += 1;
		this.deliveredRevision = this.revisionValue;
	}

	/** Prepend an older page of engine entries. */
	prependEngineEntries(entries: Array<Record<string, unknown>> | null | undefined, earlier: boolean): number {
		if (!entries || entries.length === 0) {
			this.hasEarlierValue = earlier;
			return 0;
		}
		const fresh: TranscriptRecord[] = [];
		for (const entry of entries) {
			const record = recordFromEngineEntry(entry);
			if (!record || this.byId.has(record.id)) {
				continue;
			}
			fresh.push(record);
		}
		if (fresh.length === 0) {
			this.hasEarlierValue = earlier;
			return 0;
		}
		fresh.sort((a, b) => {
			const left = a.createdAt > 0 ? a.createdAt : Number.MAX_SAFE_INTEGER;
			const right = b.createdAt > 0 ? b.createdAt : Number.MAX_SAFE_INTEGER;
			return left - right;
		});
		applyTurnIDs(fresh);
		for (const record of fresh) {
			this.byId.set(record.id, record);
		}
		this.order = [...fresh.map((record) => record.id), ...this.order];
		this.loadedFromValue += fresh.length;
		this.hasEarlierValue = earlier;
		this.pendingPull = fresh;
		this.revisionValue += 1;
		return fresh.length;
	}

	/** Mirror the session's terminal error into the ledger. */
	syncError(text: string | null): void {
		const present = typeof text === 'string' && text.trim().length > 0;
		const existing = this.byId.get('session-error');
		if (!present) {
			if (existing) {
				this.remove(['session-error']);
			}
			return;
		}
		if (existing) {
			const current = existing.parts.length > 0 ? textOf(existing.parts[0].text) : '';
			if (current === text) {
				return;
			}
		}
		this.upsert({
			id: 'session-error',
			role: 'error',
			status: 'complete',
			createdAt: existing ? existing.createdAt : Date.now(),
			completedAt: 0,
			parts: [{ id: 'session-error:text', type: 'text', text }],
		});
	}

	consumePull(): { revision: number; records: TranscriptRecord[]; loadedFrom: number; hasEarlier: boolean } | null {
		if (!this.pendingPull) {
			return null;
		}
		const records = this.pendingPull;
		this.pendingPull = null;
		return {
			revision: this.revisionValue,
			records,
			loadedFrom: this.loadedFromValue,
			hasEarlier: this.hasEarlierValue,
		};
	}

	/** Clear the ledger for a session that is being replaced. */
	reset(): void {
		this.byId.clear();
		this.order = [];
		this.dirtyUpserts.clear();
		this.dirtyRemovals.clear();
		this.pendingPromptIds.length = 0;
		this.pendingPromptByRequestId.clear();
		this.openTurns.clear();
		this.loadedFromValue = 0;
		this.hasEarlierValue = false;
		this.fullReloadPending = true;
		this.revisionValue += 1;
	}

	/**
	 * Publish the current records as a full document on the next drain.
	 *
	 * <p>Used when a view needs the whole transcript but the ledger itself is
	 * already seeded (history load or a freshly attached view). Unlike
	 * {@link reset} this never drops collected records.</p>
	 */
	requestFullReload(): void {
		this.fullReloadPending = true;
	}

	drainChanges(): TranscriptChanges {
		const baseRevision = this.deliveredRevision;
		const upserts: TranscriptRecord[] = [];
		for (const id of this.dirtyUpserts) {
			const record = this.byId.get(id);
			if (record) {
				upserts.push({ ...record, parts: record.parts.map((part) => ({ ...part })) });
			}
		}
		const removed = [...this.dirtyRemovals];
		this.dirtyUpserts.clear();
		this.dirtyRemovals.clear();
		this.deliveredRevision = this.revisionValue;
		return { baseRevision, revision: this.revisionValue, upserts, removed };
	}

	requireFullReload(): void {
		this.fullReloadPending = true;
	}

	consumeFullReload(): boolean {
		const pending = this.fullReloadPending;
		this.fullReloadPending = false;
		return pending;
	}

	private ensureRecord(id: string): TranscriptRecord {
		const existing = this.byId.get(id);
		if (existing) {
			return existing;
		}
		const fresh: TranscriptRecord = {
			id,
			role: '',
			parentID: null,
			turnID: null,
			createdAt: 0,
			completedAt: 0,
			status: 'streaming',
			model: null,
			tokens: null,
			cost: null,
			summary: false,
			agent: null,
			parts: [],
		};
		this.byId.set(id, fresh);
		this.order.push(id);
		return fresh;
	}

	private insertInEngineOrder(record: TranscriptRecord): void {
		const created = record.createdAt;
		if (created <= 0 || this.order.length === 0) {
			this.order.push(record.id);
			return;
		}
		let index = this.order.length;
		for (let i = this.order.length - 1; i >= 0; i -= 1) {
			const candidate = this.byId.get(this.order[i]);
			if (candidate && candidate.createdAt > 0 && candidate.createdAt <= created) {
				index = i + 1;
				break;
			}
			index = i;
		}
		this.order.splice(index, 0, record.id);
	}
}

/**
 * Recover the prompt link for a history page.
 *
 * <p>v2 history is a flat ordered user/assistant stream. The user prompt's
 * message id is the turn identity, so one deterministic pass stamps every
 * following assistant row until the next real user prompt. Tool-result-only
 * user rows belong to the same turn and must not reset it.</p>
 */
function applyTurnIDs(records: TranscriptRecord[]): void {
	let current: string | null = null;
	for (const record of records) {
		if (record.role === 'user' && !isToolResultOnlyRecord(record)) {
			current = record.turnID || record.id;
			record.turnID = current;
			continue;
		}
		if (record.role === 'assistant' && current && !record.turnID) {
			record.turnID = current;
		}
	}
}

function isToolResultOnlyRecord(record: TranscriptRecord): boolean {
	if (record.role !== 'user' || record.parts.length === 0) {
		return false;
	}
	return record.parts.every((part) => {
		const type = textOf(part.type);
		return type === 'tool' || type === 'tool_result';
	});
}

function normalizeStatus(status: unknown): TranscriptRecord['status'] {
	if (status === 'complete' || status === 'aborted' || status === 'error') {
		return status;
	}
	return 'streaming';
}

function applyHeader(record: TranscriptRecord, header: Partial<TranscriptRecord>): void {
	if (typeof header.role === 'string' && header.role) {
		record.role = header.role;
	}
	if (typeof header.parentID === 'string') {
		record.parentID = header.parentID;
	}
	if (typeof header.turnID === 'string') {
		record.turnID = header.turnID;
	}
	if (typeof header.turnId === 'number') {
		record.turnId = header.turnId;
	}
	if (typeof header.createdAt === 'number') {
		record.createdAt = header.createdAt;
	}
	// A late stateless header must not erase the terminal time the turn
	// settlement already wrote.
	if (typeof header.completedAt === 'number') {
		if (!(header.completedAt === 0 && record.completedAt > 0)) {
			record.completedAt = header.completedAt;
		}
	}
	if (header.status) {
		const next = normalizeStatus(header.status);
		// Once a row is terminal, a late `streaming` header must not reopen it.
		if (!(next === 'streaming' && record.status !== 'streaming')) {
			record.status = next;
		}
	}
	if (typeof header.model === 'string') {
		record.model = header.model;
	}
	if (header.tokens && typeof header.tokens === 'object') {
		record.tokens = { ...(header.tokens as Record<string, unknown>) };
	}
	if (typeof header.cost === 'number') {
		record.cost = header.cost;
	}
	if (typeof header.summary === 'boolean') {
		record.summary = header.summary;
	}
	if (typeof header.agent === 'string') {
		record.agent = header.agent;
	}
	if (header.compaction && typeof header.compaction === 'object') {
		record.compaction = {
			...(record.compaction ?? {}),
			...header.compaction,
		};
	}
	// `parts == null` means the engine only sent the header: keep what we have.
	if (Array.isArray(header.parts)) {
		if (header.parts.length > 0) {
			record.parts = record.parts.filter((part) => textOf(part.id) !== SYNTHETIC_PROMPT_PART_ID);
		}
		for (const part of header.parts) {
			mergePartInto(record, part);
		}
	}
}

function mergePartInto(record: TranscriptRecord, part: TranscriptPart): void {
	const partId = textOf(part.id);
	if (!partId) {
		record.parts.push({ ...part });
		return;
	}
	const type = textOf(part.type);
	if (type === 'text' || type === 'reasoning') {
		for (let i = record.parts.length - 1; i >= 0; i -= 1) {
			const candidate = record.parts[i];
			const candidateId = textOf(candidate.id);
			if (!candidateId.includes(':implicit:')) {
				continue;
			}
			if (textOf(candidate.type) !== type) {
				continue;
			}
			const implicitText = textOf(candidate.text);
			if (implicitText.length > textOf(part.text).length) {
				part = { ...part, text: implicitText };
			}
			record.parts.splice(i, 1);
		}
	}
	const index = record.parts.findIndex((candidate) => textOf(candidate.id) === partId);
	if (index >= 0) {
		record.parts[index] = { ...part };
	} else {
		record.parts.push({ ...part });
	}
}

function appendDeltaInto(record: TranscriptRecord, partId: string | null, kind: string, text: string): void {
	let target: TranscriptPart | undefined;
	if (partId) {
		target = record.parts.find((part) => textOf(part.id) === partId);
	} else {
		const wanted = kind === 'reasoning' ? 'reasoning' : 'text';
		for (let i = record.parts.length - 1; i >= 0; i -= 1) {
			if (textOf(record.parts[i].type) === wanted) {
				target = record.parts[i];
				break;
			}
		}
	}
	if (!target) {
		target = {
			id: partId ?? `${record.id}:implicit:${kind}`,
			type: kind === 'reasoning' ? 'reasoning' : 'text',
			text: '',
		};
		record.parts.push(target);
	}
	const field = kind === 'reasoning' && !('text' in target) ? 'thinking' : 'text';
	target[field] = `${textOf(target[field])}${text}`;
}
