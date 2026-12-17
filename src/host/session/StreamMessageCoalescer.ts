/**
 * StreamMessageCoalescer — port of cc-gui `session/StreamMessageCoalescer.java`.
 * Coalesces streaming message updates to throttle webview pushes.
 * Adaptive interval: during active streaming, scale the interval by payload size
 * (delta channel keeps text live; updateMessages carries structural blocks).
 */
import { ChatMessage } from './types';
import { convertMessageToJson, convertMessagesToJson } from '../util/MessageJsonConverter';
import { TabEvent, TabEventSink } from '../tab/TabEvent';
import { TranscriptLog } from './TranscriptLog';
import {
	EMPTY_TAB_STREAM_REF,
	withEpochs,
	withLedger,
	withSessionId,
	withTabId,
	type TabStreamRef,
} from './TabStreamRef';

const UPDATE_INTERVAL_MS = 50;
const STREAMING_MIN_INTERVAL_MS = 150;
const LARGE_PAYLOAD_THRESHOLD = 100_000;
const MEDIUM_INTERVAL_MS = 500;
const LARGE_INTERVAL_MS = 2_000;
const XLARGE_INTERVAL_MS = 5_000;
const HEARTBEAT_INTERVAL_MS = 10_000;

export interface CoalescerTarget {
	/** 推 `updateMessages(json, seq)` 或 `updateMessageTail(json, baseIndex, seq)`。 */
	callUpdateMessages(fn: 'updateMessages' | 'updateMessageTail', args: string[]): void;
	/** 推 `onStreamingHeartbeat`。 */
	callHeartbeat(): void;
	isDisposed(): boolean;
	/**
	 * 消息快照推送后，把用量兜底推给前端。
	 *
	 * <p>入参是「窗口 + 草稿」拼合后的完整序列：用量描述的是会话最新状态，
	 * 少算正在生成的那一条会让上下文环在整轮里停在旧值。</p>
	 */
	pushUsageUpdate(messages: ChatMessage[]): void;
	/** 流结束（turn 的流式段结束）时回调宿主。 */
	onStreamEnded?(): void;
}

interface MessageTransport {
	messages: ChatMessage[];
}

export class StreamMessageCoalescer {
	private readonly target: CoalescerTarget;
	private readonly eventSink?: TabEventSink;
	private streamActive = false;
	private updateScheduled = false;
	private lastUpdateAtMs = 0;
	private updateSequence = 0;
	private lastPayloadChars = 0;
	private lastPushedSequence = 0;
	private pendingMessages: ChatMessage[] | null = null;
	/**
	 * 待投递的草稿（引擎仍在生成的那条），与 pendingMessages 同一帧。
	 *
	 * <p>它永远不进 pendingMessages：裁剪基准（前缀稳定性比较）只对已确认
	 * 窗口成立，草稿每帧完整单独发送，不参与裁剪，也不影响窗口基址。</p>
	 */
	private pendingLive: ChatMessage | null = null;
	/** pendingMessages 对应的宿主窗口基址（全局索引，见 SessionState 窗口化）。 */
	private pendingBaseIndex = 0;
	private lastSnapshot: ChatMessage[] | null = null;
	private lastSnapshotBaseIndex = 0;

	/**
	 * The single identity snapshot every frame is built from.
	 *
	 * <p>Address, session, incarnation and ledger change together on a rebind;
	 * publishers capture this value, never the individual fields.</p>
	 */
	private ref: TabStreamRef = EMPTY_TAB_STREAM_REF;
	private errorTextSupplier: (() => string | null) | null = null;

	getRef(): TabStreamRef {
		return this.ref;
	}

	setRef(next: TabStreamRef | null): void {
		this.ref = next ?? EMPTY_TAB_STREAM_REF;
	}

	setTranscriptLog(log: TranscriptLog | null): void {
		this.ref = withLedger(this.ref, log);
	}

	setTabId(tabId: string | null): void {
		this.ref = withTabId(this.ref, tabId);
	}

	setErrorTextSupplier(supplier: (() => string | null) | null): void {
		this.errorTextSupplier = supplier;
	}

	/**
	 * Update the incarnation stamps carried by transcript frames.
	 *
	 * <p>When {@code tabEpoch} is omitted the current tab epoch is kept: a
	 * session restart changes the engine incarnation, but the tab binding (and
	 * therefore its epoch) is owned by the tab record and must not be reset to
	 * 0 here — that would make every following stage look divergent.</p>
	 */
	setEpochs(engineEpoch: string, tabEpoch?: number): void {
		this.ref = withEpochs(this.ref, engineEpoch, tabEpoch);
	}

	getTabId(): string | null {
		return this.ref.tabId;
	}

	setSessionId(sessionId: string | null): void {
		this.ref = withSessionId(this.ref, sessionId);
	}

	getSessionId(): string | null {
		return this.ref.sessionId;
	}

	private updateTimer: NodeJS.Timeout | null = null;
	private heartbeatTimer: NodeJS.Timeout | null = null;
	private transcriptTimer: NodeJS.Timeout | null = null;
	private transcriptPublishScheduled = false;

	constructor(target: CoalescerTarget, eventSink?: TabEventSink) {
		this.target = target;
		this.eventSink = eventSink;
	}

	enqueue(messages: ChatMessage[], baseIndex = 0, live: ChatMessage | null = null): void {
		if (this.target.isDisposed()) {
			console.log('[StreamMessageCoalescer] enqueue BLOCKED: target disposed');
			return;
		}
		const snapshot = [...messages];
		this.pendingMessages = snapshot;
		this.pendingBaseIndex = baseIndex;
		this.pendingLive = live;
		console.log('[StreamMessageCoalescer] enqueue messages:', snapshot.length, 'streamActive:', this.streamActive);
		this.schedulePush();
		if (this.streamActive) {
			this.startHeartbeat();
		}
	}

	onStreamStart(): void {
		this.streamActive = true;
		this.startHeartbeat();
	}

	onStreamEnd(): void {
		this.clearHeartbeat();
		this.streamActive = false;
		this.lastPayloadChars = 0;
		// 流结束保留 pendingMessages：SessionCallbackAdapter.onStreamEnd 随后调
		// flush() 把它作为最终快照投递给 webview（先快照后 onStreamEnd 信号的
		// 顺序保证）。这里若清掉它，flush 只能回退到上一次已投递的旧快照 ——
		// 中断/异常收尾时最终内容会被旧数据覆盖（消息“消失”的根源之一）。
		// 定时推送若还挂着，取消它，让 flush 的全量投递成为流的最后一次推送。
		this.clearUpdate();
		this.updateScheduled = false;

		this.target.onStreamEnded?.();
	}

	/**
	 * 重置流状态（如新建会话）。返回重置后的序列号作为屏障；旧会话已分发的
	 * 快照携带更小序列号，前端 `__minAcceptedUpdateSequence` 守卫会拒绝它们。
	 */
	resetStreamState(): number {
		this.clearUpdate();
		this.clearHeartbeat();
		this.streamActive = false;
		this.updateScheduled = false;
		this.pendingMessages = null;
		this.pendingBaseIndex = 0;
		this.pendingLive = null;
		this.lastSnapshot = null;
		this.lastSnapshotBaseIndex = 0;

		this.lastUpdateAtMs = 0;
		this.lastPayloadChars = 0;
		this.lastPushedSequence = ++this.updateSequence;
		return this.lastPushedSequence;
	}

	isStreamActive(): boolean {
		return this.streamActive;
	}

	/** 立即冲刷挂起的消息，完成后可选执行回调（携带序列号）。 */
	flush(afterFlushOnEdt?: (sequence: number) => void): void {
		if (this.target.isDisposed()) {
			return;
		}
		this.clearUpdate();
		this.updateScheduled = false;
		const snapshot = this.pendingMessages ?? this.lastSnapshot;
		const baseIndex = this.pendingMessages != null ? this.pendingBaseIndex : this.lastSnapshotBaseIndex;
		const live = this.pendingMessages != null ? this.pendingLive : null;
		this.pendingMessages = null;
		const sequence = ++this.updateSequence;

		if (snapshot == null) {
			afterFlushOnEdt?.(sequence);
			return;
		}
		this.sendToWebView(snapshot, sequence, afterFlushOnEdt, baseIndex, live);
	}

	dispose(): void {
		this.clearUpdate();
		this.clearHeartbeat();
		this.clearTranscriptPublish();
	}

	/**
	 * Publish ledger changes without waiting for a legacy snapshot.
	 *
	 * <p>A record fact owns its row. The stage must follow the fact, not the
	 * legacy `updateMessages` cadence: a user prompt has no live assistant row,
	 * so coupling them made a sent bubble wait for a reply that might never
	 * arrive.</p>
	 */
	requestTranscriptPublish(): void {
		if (this.target.isDisposed() || this.transcriptPublishScheduled) {
			return;
		}
		this.transcriptPublishScheduled = true;
		// Capture the identity when the publish is requested: a later rebind
		// must not retroactively change which tab/ledger this frame belongs to.
		const snapshot = this.ref;
		this.transcriptTimer = setTimeout(() => {
			this.transcriptTimer = null;
			this.transcriptPublishScheduled = false;
			if (this.target.isDisposed()) {
				return;
			}
			this.publishTranscript(snapshot);
		}, 50);
	}

	// =========================================================================

	private effectiveIntervalMs(): number {
		if (!this.streamActive) {
			return UPDATE_INTERVAL_MS;
		}
		const chars = this.lastPayloadChars;
		if (chars > 500_000) {
			return XLARGE_INTERVAL_MS;
		}
		if (chars > 200_000) {
			return LARGE_INTERVAL_MS;
		}
		if (chars > LARGE_PAYLOAD_THRESHOLD) {
			return MEDIUM_INTERVAL_MS;
		}
		return STREAMING_MIN_INTERVAL_MS;
	}

	private schedulePush(): void {
		if (this.target.isDisposed()) {
			return;
		}
		if (this.updateScheduled) {
			return;
		}
		const intervalMs = this.effectiveIntervalMs();
		const elapsed = Date.now() - this.lastUpdateAtMs;
		const delayMs = Math.max(0, intervalMs - elapsed);
		this.updateScheduled = true;
		++this.updateSequence;

		this.updateTimer = setTimeout(() => {
			this.updateTimer = null;
			this.updateScheduled = false;
			this.lastUpdateAtMs = Date.now();
			const snapshot = this.pendingMessages;
			const baseIndex = this.pendingBaseIndex;
			const live = this.pendingLive;
			this.pendingMessages = null;
			const sequence = this.updateSequence;

			if (this.target.isDisposed()) {
				return;
			}
			if (snapshot != null) {
				this.sendToWebView(snapshot, sequence, undefined, baseIndex, live);
			}
			if (this.pendingMessages != null && !this.target.isDisposed()) {
				this.schedulePush();
			}
		}, delayMs);
	}

	/**
	 * Dual-write the record-level transcript beside the legacy snapshot.
	 *
	 * <p>`open` replaces the view's document; `stage` folds one drain of facts
	 * keyed by `baseRevision`. A view whose revision does not match asks for a
	 * full copy instead of guessing.</p>
	 */
	private publishTranscript(snapshot: TabStreamRef = this.ref): void {
		const log = snapshot.ledger;
		if (!log || !this.eventSink || !snapshot.tabId) {
			return;
		}
		const tabId = snapshot.tabId;
		const sessionId = snapshot.sessionId;
		const engineEpoch = snapshot.engineEpoch;
		const tabEpoch = snapshot.tabEpoch;
		log.syncError(this.errorTextSupplier ? this.errorTextSupplier() : null);
		const full = log.consumeFullReload();
		const changes = log.drainChanges();
		if (full) {
			const allRecords = log.records();
			const fullJson = JSON.stringify(allRecords);
			const chunkSize = 200;
			if (fullJson.length > 256_000 && allRecords.length > chunkSize) {
				const total = Math.ceil(allRecords.length / chunkSize);
				for (let i = 0; i < total; i += 1) {
					const chunk = allRecords.slice(i * chunkSize, (i + 1) * chunkSize);
					this.eventSink(new TabEvent({
						type: 'transcript.open',
						tabId: tabId,
						epoch: 0,
						sessionId: sessionId,
						seq: null,
						payload: {
							engineEpoch: engineEpoch,
							tabEpoch: tabEpoch,
							revision: log.revision(),
							loadedFrom: log.loadedFrom(),
							hasEarlier: log.hasEarlier(),
							chunkIndex: i,
							chunkTotal: total,
							records: chunk,
						},
						legacy: false,
					}));
				}
				return;
			}
			this.eventSink(new TabEvent({
				type: 'transcript.open',
				tabId: tabId,
				epoch: 0,
				sessionId: sessionId,
				seq: null,
				payload: {
					engineEpoch: engineEpoch,
					tabEpoch: tabEpoch,
					revision: log.revision(),
					loadedFrom: log.loadedFrom(),
					hasEarlier: log.hasEarlier(),
					records: allRecords,
				},
				legacy: false,
			}));
			return;
		}
		const pull = log.consumePull();
		if (pull) {
			this.eventSink(new TabEvent({
				type: 'transcript.pull',
				tabId: tabId,
				epoch: 0,
				sessionId: sessionId,
				seq: null,
				payload: {
					engineEpoch: engineEpoch,
					tabEpoch: tabEpoch,
					revision: pull.revision,
					loadedFrom: pull.loadedFrom,
					hasEarlier: pull.hasEarlier,
					records: pull.records,
				},
				legacy: false,
			}));
		}
		if (changes.upserts.length === 0 && changes.removed.length === 0) {
			return;
		}
		const ops: Array<Record<string, unknown>> = [];
		for (const record of changes.upserts) {
			ops.push({ op: 'upsert', record });
		}
		for (const id of changes.removed) {
			ops.push({ op: 'drop', id });
		}
		this.eventSink(new TabEvent({
			type: 'transcript.stage',
			tabId: tabId,
			epoch: 0,
			sessionId: sessionId,
			seq: null,
			payload: {
				engineEpoch: engineEpoch,
				tabEpoch: tabEpoch,
				baseRevision: changes.baseRevision,
				revision: changes.revision,
				ops,
			},
			legacy: false,
		}));
	}

	private sendToWebView(
		messages: ChatMessage[],
		sequence: number,
		afterSendOnEdt?: (sequence: number) => void,
		baseIndex = 0,
		live: ChatMessage | null = null,
	): void {
		this.lastSnapshot = messages;
		this.lastSnapshotBaseIndex = baseIndex;
		console.log('[StreamMessageCoalescer] sendToWebView called, seq:', sequence, 'lastPushed:', this.lastPushedSequence, 'messages:', messages.length, 'baseIndex:', baseIndex);

		const transportMessages = messages;

		let json: string;
		let liveJson: string | null = null;
		try {
			json = convertMessagesToJson(transportMessages);
			liveJson = live != null ? convertMessageToJson(live) : null;
			this.lastPayloadChars = json.length + (liveJson?.length ?? 0);
		} catch (err) {
			console.warn(`[StreamMessageCoalescer] Failed to serialize: ${(err as Error).message}`);
			afterSendOnEdt?.(sequence);
			return;
		}

		if (this.target.isDisposed()) {
			afterSendOnEdt?.(sequence);
			return;
		}

		// 丢弃真正乱序的帧：大载荷延迟送达的旧帧不得把列表回滚。
		if (sequence < this.lastPushedSequence) {
			console.log('[StreamMessageCoalescer] sendToWebView DROPPED: seq', sequence, '< lastPushed', this.lastPushedSequence);
			afterSendOnEdt?.(sequence);
			return;
		}
		this.lastPushedSequence = sequence;
		console.log('[StreamMessageCoalescer] sendToWebView SENDING: seq', sequence);

		const snapshot = this.ref;
		try {
			if (this.eventSink && snapshot.tabId) {
				// The record ledger is the data plane; publishTranscript below
				// sends `open`/`stage`. No legacy snapshot is emitted here.
			} else {
				// 全量快照现在承载的是宿主「窗口」而非完整历史，第三个参数
				// 把窗口基址（全局序号）告知 webview，webview 侧据此做窗口
				// 精确替换/合并（缺省视为 0，兼容旧语义）。
				this.target.callUpdateMessages('updateMessages', [
					json,
					String(sequence),
					String(baseIndex),
					liveJson ?? '',
				]);
			}
			// 用量按「窗口 + 草稿」的完整序列计算：正在生成的那条也带 usage。
			this.target.pushUsageUpdate(live != null ? [...messages, live] : messages);
			// Record-level transcript, dual-written beside the legacy frame.
			this.publishTranscript(snapshot);
		} catch (err) {
			console.warn(`[StreamMessageCoalescer] Failed to push updateMessages: ${(err as Error).message}`);
		}

		afterSendOnEdt?.(sequence);
	}

	// ===== 流式心跳 =====

	private startHeartbeat(): void {
		this.clearHeartbeat();
		this.heartbeatTimer = setTimeout(() => {
			this.heartbeatTimer = null;
			if (!this.streamActive || this.target.isDisposed()) {
				return;
			}
			try {
				if (this.eventSink && this.ref.tabId) {
					this.eventSink(new TabEvent({
						type: 'turn.heartbeat',
						tabId: this.ref.tabId,
						epoch: 0,
						sessionId: this.ref.sessionId,
						payload: {},
						legacy: false,
					}));
				} else {
					this.target.callHeartbeat();
				}
			} catch {
				// 忽略心跳失败
			}
			this.startHeartbeat();
		}, HEARTBEAT_INTERVAL_MS);
	}

	private clearHeartbeat(): void {
		if (this.heartbeatTimer) {
			clearTimeout(this.heartbeatTimer);
			this.heartbeatTimer = null;
		}
	}

	private clearUpdate(): void {
		if (this.updateTimer) {
			clearTimeout(this.updateTimer);
			this.updateTimer = null;
		}
	}

	private clearTranscriptPublish(): void {
		if (this.transcriptTimer) {
			clearTimeout(this.transcriptTimer);
			this.transcriptTimer = null;
		}
		this.transcriptPublishScheduled = false;
	}
}

function selectMessageTransport(messages: ChatMessage[], _previousMessages: ChatMessage[] | null): MessageTransport {
	return { messages };
}

