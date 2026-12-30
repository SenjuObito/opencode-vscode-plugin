import { TabRegistry } from '../tab/TabRegistry';
import { TabId } from '../tab/TabId';
import { TabRecord } from '../tab/TabRecord';
import { TabState } from '../tab/TabState';
import { TabEvent, TabEventSink } from '../tab/TabEvent';
import { TabCommand, TabCommandRouter, TabCommandRouteResult } from '../tab';
import { TabSessionFactory } from '../tab/TabSessionFactory';
import { ViewRegistry, ViewRecord } from './ViewRegistry';
import { TabEventRouter } from './TabEventRouter';
import { PromptRegistry } from '../prompt/PromptRegistry';
import { TabSessionCommandHandler } from './TabSessionCommandHandler';
import { TabFileCommandHandler } from './TabFileCommandHandler';
import { TabAttachmentCommandHandler } from './TabAttachmentCommandHandler';
import { TabAttachmentStore } from '../attachments/TabAttachmentStore';
import { TabQueuePump } from '../queue/TabQueuePump';
import type { TabSender } from '../handlers/TabSender';
import type { TabQueueItem } from '../tab/TabQueue';
import { isTabQueueCommand } from '../tab/TabQueue';
import type { TabQueueCommand } from '../tab/TabQueue';
import { HostCommand, RequestIdDeduplicator, CommandRejectCode } from '../router/HostCommand';
import type { WebviewChannel, FileOps, TabSessionContext } from '../router/HandlerContext';
import type { SettingsService } from '../settings/SettingsService';
import type { OpenCodeDaemonBridge } from '../provider/OpenCodeDaemonBridge';
import type { FileEntry } from '../handlers/FileHandler';
import type { OpenCodeSession } from '../session/OpenCodeSession';
import type { JsTarget } from '../session/SessionCallbackAdapter';
import type { SessionManager } from '../session/SessionManager';
import { isValidPermissionMode } from '../session/SessionState';
import { isEnginePlaceholderTitle } from '../session/SessionTitles';
import { convertMessagesToJson } from '../util/MessageJsonConverter';
import { PluginFileLogger } from '../util/PluginFileLogger';

export interface ChatWindowOptions {
	settings: SettingsService;
	daemon: OpenCodeDaemonBridge;
	fileOps: FileOps;
	fallbackWorkingDirectoryResolver: () => string | null;
	/**
	 * 为一个 tab 创建会话（输出经 `viewSink` 归属到该 tab）。
	 * 缺省不创建会话——单会话/单测路径保持原样，`TabRecord.getSession()` 为 null。
	 */
	createSession?: (
		viewSink: JsTarget,
		autoOpenFileEnabledResolver?: () => boolean,
		eventSink?: TabEventSink,
	) => OpenCodeSession | null;
	/** 会话新建后的初始化（从持久化设置回灌 model / mode / effort）。 */
	configureSession?: (session: OpenCodeSession) => void;
	/** 服务端分配了会话 id、且已绑定到 tab 时回调（历史索引 / 标题等）。 */
	onSessionBound?: (tabId: string, sessionId: string) => void;
	/** 把历史会话加载进 tab（`session.load`）：由 ChatInstance 接到 HistoryHandler。 */
	loadSession?: (sessionId: string, options?: { restoreSessionState?: boolean }) => void;
	/**
	 * 把该会话更早的一页历史前插到它所属的 tab（`session.loadEarlier`）。
	 * 由 ChatInstance 接到 HistoryHandler；缺省时命令被忽略（无分页能力）。
	 */
	loadEarlierMessages?: (sessionId: string) => void;
	/**
	 * 附件落盘根目录（通常是 `<globalStorage>/attachments`）。
	 * 缺省 null：附件命令仍会注册，但 prepare 会明确报「附件目录不可用」。
	 */
	attachmentsRoot?: string | null;
	/** 重新枚举 agent 目录（`agents.list`）：由 ChatInstance 接到 AgentHandler。 */
	requestAgents?: () => void;
	/** 保存导出文件（窗口级 `save_json`，不带 tab）。 */
	saveText?: (content: string, filename: string) => void;
	/** 读取子代理 transcript（`subagent.history`，按会话归属）。 */
	loadSubagentHistory?: (payload: string) => void;
	/** Window-level v2 commands are dispatched by the ChatInstance handlers. */
	dispatchWindowCommand?: (type: string, payload: Record<string, unknown>) => boolean;
	/**
	 * 列举候选文件（v2 `files.list`）：由 ChatInstance 接到 FileHandler。
	 * 空 query / `@dir/` 走 opencode `fs.list`，有搜索文本走 `fs.find`；
	 * 目录由宿主按目标 tab 的 cwd 给出。
	 */
	listFiles?: (
		query: string,
		currentPath: string,
		directory: string | undefined,
	) => Promise<FileEntry[]>;
	/**
	 * 关 tab 时被作废的未决 prompt id。
	 * 宿主必须把它们 deny / rejectQuestion 掉，否则服务端一直在等。
	 */
	onPromptsRejected?: (requestIds: string[]) => void;
}

/**
 * ChatWindow — Top-level owner for all tabs and views in VS Code (Single Instance, Multiple Views).
 * Owns TabRegistry, ViewRegistry, PromptRegistry, TabEventRouter and TabCommandRouter.
 */
export class ChatWindow {
	readonly registry: TabRegistry;
	readonly viewRegistry: ViewRegistry;
	readonly promptRegistry: PromptRegistry;
	readonly eventRouter: TabEventRouter;
	readonly commandRouter: TabCommandRouter;
	readonly sessionCommandHandler: TabSessionCommandHandler;
	readonly fileCommandHandler: TabFileCommandHandler;
	readonly sessionFactory: TabSessionFactory;
	readonly attachments: TabAttachmentStore;
	readonly attachmentCommandHandler: TabAttachmentCommandHandler;
	readonly queuePump: TabQueuePump;
	readonly deduplicator = new RequestIdDeduplicator(2048);

	private readonly options: ChatWindowOptions;
	private readonly daemon: OpenCodeDaemonBridge;
	private readonly fallbackWorkingDirectoryResolver: () => string | null;
	/** Injected after construction: SessionHandler owns the HandlerContext. */
	private tabSender: TabSender | null = null;
	/** 会话 id 分配监听器的注销函数（关闭 tab 时清理）。 */
	private readonly bindingUnsubs = new Map<string, () => void>();
	private sessionManager: SessionManager | null = null;
	/** INV-7：缺失 tab 身份而被丢弃的命令/事件计数（诊断用）。 */
	private unattributedCount = 0;

	constructor(options: ChatWindowOptions) {
		this.options = options;
		this.daemon = options.daemon;
		this.fallbackWorkingDirectoryResolver = options.fallbackWorkingDirectoryResolver;

		this.registry = new TabRegistry();
		// A tab snapshots the global file-context switch when it is created;
		// after that the tab owns it, so changing the setting only affects tabs
		// created later (same model as idea's TabRegistry seed).
		this.registry.setAutoOpenFileDefault(() => {
			// 与设置页写入口径一致：按主工作区路径取全局值。
			const projectPath = typeof options.settings?.getPrimaryWorkspaceRoot === 'function'
				? options.settings.getPrimaryWorkspaceRoot()
				: null;
			return projectPath ? options.settings.getAutoOpenFileEnabled(projectPath) : false;
		});
		this.registry.setDefaultModeSeed(() => {
			const prefs = typeof options.settings?.getUiPreferences === 'function'
				? options.settings.getUiPreferences()
				: null;
			const mode = typeof prefs?.defaultMode === 'string' ? prefs.defaultMode.trim() : '';
			return mode && mode !== 'default' ? mode : 'build';
		});
		this.promptRegistry = new PromptRegistry();
		this.viewRegistry = new ViewRegistry((newHostId) => {
			this.eventRouter.publish(
				new TabEvent({
					type: 'prompt.host.changed',
					tabId: this.registry.getActiveTabId()?.value || '',
					epoch: 0,
					payload: { viewId: newHostId },
				}),
			);
		});
		this.eventRouter = new TabEventRouter(this.viewRegistry);
		this.registry.setEventSink((event) => {
			// A title belongs to the session, not to whichever adapter carried
			// it: re-address it to the owning tab and persist it on the host
			// record before the webview sees it (idea's `applyTitleEvent`).
			const titled = event.type === 'tab.title.changed' ? this.applyTitleEvent(event) : event;
			// The adapter's tab id says where the session was when the adapter
			// was built; a rebind or a fork can make it stale. The registry is
			// the only owner of the session↔tab binding, so the single publish
			// choke point rewrites the id here and the webview can route by
			// tabId alone (idea's `publishTabEvent` does the same).
			const routed = this.reAddressToOwner(titled);
			// A window-level event (no tab id) still has to be published — the
			// router puts it on the global lane — but it owns no record, so the
			// epoch and the queue side effects do not apply to it.
			const record = routed.tabId ? this.registry.get(TabId.of(routed.tabId)) : null;
			this.eventRouter.publish(record ? routed.withEpoch(record.getEpoch()) : routed);
			// The queue consumes the next item only after a turn really ended.
			// This is the one place every tab-owned event passes through, so a
			// background tab settles here exactly like the visible one.
			if (!record) {
				return;
			}
			if (event.type === 'turn.settled') {
				this.queuePump.onTabSettled(record);
			} else if (event.type === 'session.loading') {
				if (event.payload?.loading === false) {
					this.queuePump.onTabIdle(record);
				}
			} else {
				this.routeQueueCommandResult(record, event);
			}
		});

		this.commandRouter = new TabCommandRouter(this.registry);
		this.sessionCommandHandler = new TabSessionCommandHandler({
			registry: this.registry,
			eventRouter: this.eventRouter,
			daemon: () => this.daemon,
			resolveCwd: () => this.fallbackWorkingDirectoryResolver() ?? undefined,
			onForkBound: (targetTabId, newSessionId) => {
				this.bindForkedSession(targetTabId, newSessionId);
			},
			// Command results must pass the same choke point as session events,
			// otherwise a queued command would never leave its in-flight state.
			publishEvent: (event) => this.publishCommandResult(event),
		});

		this.fileCommandHandler = new TabFileCommandHandler({
			listFiles: (query, currentPath, directory) =>
				this.options.listFiles
					? this.options.listFiles(query, currentPath, directory)
					: Promise.resolve([]),
			publish: (tabId, epoch, payload) => {
				this.eventRouter.publish(
					new TabEvent({
						type: 'files.listed',
						tabId,
						epoch,
						payload,
					}),
				);
			},
		});

		this.sessionFactory = new TabSessionFactory(this.registry, {
			newSession: (cwd, tabId) => this.createSessionForTab(cwd, tabId),
			adapterOf: (session) => session.getAdapter() ?? null,
			coalescerOf: (session) => session.getAdapter().getCoalescer() ?? null,
		});
		this.attachments = new TabAttachmentStore(this.options.attachmentsRoot ?? null);
		this.attachmentCommandHandler = new TabAttachmentCommandHandler({
			store: () => this.attachments,
			reportError: (record, message) => this.publishTabError(record, message),
		});
		this.queuePump = new TabQueuePump({
			getTab: (tabId) => {
				try {
					return this.registry.get(TabId.of(tabId));
				} catch {
					return null;
				}
			},
			liveTabs: () => this.registry.liveTabs(),
			publishQueue: (record) => this.publishQueueState(record),
			reportError: (record, message) => this.publishTabError(record, message),
			isDaemonAlive: () => this.daemon.isAlive(),
			hasPendingPrompt: (tabId) => this.promptRegistry.pendingForTab(tabId).length > 0,
			sender: () => this.tabSender,
			executeCommand: (record, item) => this.executeQueueCommand(record, item),
		});

		this.registerBuiltinTabCommands();
		this.registerQueueCommands();
		this.registerContextCommands();
		this.registerSessionRuntimeCommands();
		this.registerAttachmentCommands();
		this.ensureInitialTab();
	}

	private ensureInitialTab(): TabRecord {
		if (this.registry.size() === 0) {
			// Idea's window owns a bootstrap tab from construction time: the
			// webview starts with the same `tab-1` identity and can send tab-scoped
			// commands before the first resync. The provisional session makes the
			// first send reuse it instead of racing a lazy creation.
			const initialId = TabId.of('tab-1');
			const cwd = this.fallbackWorkingDirectoryResolver() || '';
			const prepared = this.sessionFactory.prepare(initialId, cwd);
			this.registry.activate(initialId);
			this.eventRouter.setActiveTabId(initialId.value);
			return prepared.tab;
		}
		return this.registry.liveTabs()[0];
	}

	private registerBuiltinTabCommands(): void {
		// tab.create
		this.commandRouter.register('tab.create', (command) => {
			const tabId = command.tabId;
			const cwd = this.fallbackWorkingDirectoryResolver() || '';
			const record = this.registry.create(tabId, cwd);
			this.registry.activate(tabId);
			this.eventRouter.setActiveTabId(tabId.value);

			this.eventRouter.publish(
				new TabEvent({
					type: 'tab.created',
					tabId: tabId.value,
					epoch: record.epoch,
					payload: {
						tabId: tabId.value,
						title: record.getTitle(),
						// 宿主是 tab 开关与默认模式的唯一真源：新建 tab 的初值随事件下发，
						// 前端不再自行猜测（否则两边可能读到不同的全局设置）。
						autoOpenFileEnabled: record.getSettings().isAutoOpenFileEnabled(),
						permissionMode: record.getSettings().getPermissionMode(),
					},
				}),
			);
			this.eventRouter.publish(
				new TabEvent({
					type: 'tab.activated',
					tabId: tabId.value,
					epoch: record.epoch,
					payload: { tabId: tabId.value },
				}),
			);
			// 新 tab 是空的：回放（无会话）会把视图清成空态，与旧 create_new_session 等价。
			// 用 setTimeout 让 v2 批次先 drain：否则 legacy 回放会先于 tab.activated
			// 到达其他视图，消息会写进切换前的 tab。
			setTimeout(() => this.replayTab(record), 0);
		});

		// tab.activate
		this.commandRouter.register('tab.activate', (command) => {
			const tabId = command.tabId;
			this.registry.activate(tabId);
			this.eventRouter.setActiveTabId(tabId.value);

			this.eventRouter.publish(
				new TabEvent({
					type: 'tab.activated',
					tabId: tabId.value,
					epoch: this.registry.get(tabId)?.epoch || 0,
					payload: { tabId: tabId.value },
				}),
			);
			// 宿主状态权威：后台 tab 的流式输出被投影丢弃，切回时补一份快照。
			// 延后一拍，确保 tab.activated 先于消息快照到达（多视图切换顺序）。
			const record = this.registry.get(tabId);
			if (record) {
				setTimeout(() => this.replayTab(record), 0);
			}
		});

		// tab.close
		this.commandRouter.register('tab.close', (command) => {
			const tabId = command.tabId;
			const closing = this.registry.get(tabId);
			if (closing) {
				closing.queue.clearAll();
			}
			const rejectedPrompts = this.promptRegistry.rejectForTab(tabId.value);
			if (rejectedPrompts.length > 0) {
				PluginFileLogger.info(
					'ChatWindow',
					`tab ${tabId.value} closed: rejecting ${rejectedPrompts.length} pending prompt(s)`,
				);
				this.options.onPromptsRejected?.(rejectedPrompts);
			}
			this.bindingUnsubs.get(tabId.value)?.();
			this.bindingUnsubs.delete(tabId.value);
			this.attachments.releaseTab(tabId.value);
			const closed = this.registry.close(tabId);
			if (!closed) {
				return;
			}
			this.eventRouter.publish(
				new TabEvent({
					type: 'tab.closed',
					tabId: tabId.value,
					epoch: closed.epoch,
					payload: { tabId: tabId.value },
				}),
			);
			// 关闭只删记录（与 idea 的 closeSession 一致）：宿主不补建 tab，也不
			// 代选下一个 active。补建与切换都由发起视图下发（`tab.create` /
			// `tab.activate`）；否则「关闭全部」会同时产生宿主补建的 tab 与 webview
			// 补建的新 tab，前台出现两个空白会话。
			this.eventRouter.setActiveTabId(this.registry.getActiveTabId()?.value ?? null);
		});

		// tab.title.set
		this.commandRouter.register('tab.title.set', (command) => {
			const record = this.registry.get(command.tabId);
			if (record) {
				const title = command.string('title') || '';
				record.getSettings().applyUserTitle(title);
				this.eventRouter.publish(
					new TabEvent({
						type: 'tab.title.changed',
						tabId: command.tabId.value,
						epoch: record.epoch,
						sessionId: record.getSessionIdString(),
						payload: { title, source: 'user' },
					}),
				);
			}
		});

		// tab.reorder
		this.commandRouter.register('tab.reorder', (command) => {
			const rawOrder = command.payload.tabIds;
			if (Array.isArray(rawOrder)) {
				const newOrder = rawOrder
					.filter((id) => typeof id === 'string')
					.map((id) => TabId.of(id as string));
				this.registry.reorder(newOrder);
				this.eventRouter.publish(
					new TabEvent({
						type: 'tab.reordered',
						tabId: this.registry.getActiveTabId()?.value || '',
						epoch: 0,
						payload: { tabIds: this.registry.getOrder().map((t) => t.value) },
					}),
				);
			}
		});

		// tab.draft.changed
		this.commandRouter.register('tab.draft.changed', (command) => {
			const record = this.registry.get(command.tabId);
			if (record) {
				const draft = command.string('draft') || '';
				record.getSettings().setDraft(draft);
				this.eventRouter.publish(
					new TabEvent({
						type: 'tab.draft.changed',
						tabId: command.tabId.value,
						epoch: record.epoch,
						payload: {
							tabId: command.tabId.value,
							draft,
							// 回显来源视图：发送方忽略自己的回声，避免光标跳动。
							sourceViewId: typeof command.payload.sourceViewId === 'string'
								? command.payload.sourceViewId
								: '',
						},
					}),
				);
			}
		});

		// session operations
		this.commandRouter.register('session.fork', (cmd) => this.sessionCommandHandler.fork(cmd));
		this.commandRouter.register('session.revert', (cmd) => this.sessionCommandHandler.revert(cmd));
		this.commandRouter.register('session.unrevert', (cmd) => this.sessionCommandHandler.unrevert(cmd));
		this.commandRouter.register('session.compact', (cmd) => this.sessionCommandHandler.compact(cmd));
		this.commandRouter.register('session.share', (cmd) => this.sessionCommandHandler.share(cmd));
		this.commandRouter.register('session.unshare', (cmd) => this.sessionCommandHandler.unshare(cmd));

		// session.rename：tab 重命名同步服务端标题（§7.8）。本地标题由 tab.title.set
		// 立即生效；这里只把同一份标题写回 opencode，历史列表/其他设备才能看到。
		this.commandRouter.register('session.rename', (command) => {
			const record = this.registry.get(command.tabId);
			const title = command.string('title')?.trim();
			const sessionId = record?.getSessionIdString();
			if (!record || !title || !sessionId) {
				return;
			}
			record.getSettings().applyUserTitle(title);
			this.daemon.request(
				'opencode.updateSessionTitle',
				{
					sessionId,
					title,
					directory: record.getCwd() || undefined,
				},
				{ onLine: () => {}, onError: () => {}, onComplete: () => {} },
			);
		});

		// subagent.history：按 tab 读取子代理 transcript（A20 修：此前只有 legacy
		// `load_subagent_session`，A19 移植的 AgentGroupBlock 发的 v2 命令无人接收）。
		this.commandRouter.register('subagent.history', (command) => {
			this.options.loadSubagentHistory?.(JSON.stringify(command.payload));
		});
	}

	/**
	 * Tab-owned outbox commands.
	 *
	 * <p>The webview no longer decides when to send: it uploads the attachments
	 * under the tab, freezes the send context, and hands the item over. The
	 * pump sends it now or after the tab's current turn settles — never to
	 * another tab.</p>
	 */
	private registerQueueCommands(): void {
		this.commandRouter.register('queue.enqueue', (command, record) => {
			if (!record) {
				return;
			}
			const item = parseQueueItem(command.payload.item, record);
			if (!item) {
				this.publishTabError(record, '排队失败：消息内容无效');
				return;
			}
			const queued = this.queuePump.enqueue(record, item);
			if (!queued.ok) {
				this.publishTabError(record, `排队失败：${queued.reason ?? '未知原因'}`);
			}
		});
		this.commandRouter.register('queue.remove', (command, record) => {
			const itemId = command.string('itemId');
			if (!record || !itemId) {
				return;
			}
			const dropped = record.queue.items().find((item) => item.id === itemId);
			this.queuePump.remove(record, itemId);
			this.releaseQueueAttachments(record.getTabId().value, dropped ? [dropped] : []);
		});
		this.commandRouter.register('queue.clear', (_command, record) => {
			if (!record) {
				return;
			}
			const dropped = [...record.queue.items()];
			this.queuePump.clear(record);
			this.releaseQueueAttachments(record.getTabId().value, dropped);
		});
		this.commandRouter.register('queue.resume', (_command, record) => {
			if (!record) {
				return;
			}
			this.queuePump.resume(record);
		});
	}

	/** Drop uploaded bytes of items that will never be sent. */
	private releaseQueueAttachments(tabId: string, items: TabQueueItem[]): void {
		for (const item of items) {
			for (const attachment of item.attachments ?? []) {
				this.attachments.abort(tabId, attachment.attachmentId);
			}
		}
	}

	private publishQueueState(record: TabRecord): void {
		this.publishRecordEvent(record, 'tab.queue.changed', {
			tabId: record.getTabId().value,
			sessionId: record.getSessionIdString(),
			...record.queue.toJson(),
		});
	}

	/**
	 * Execute one queued session command through the same handler a direct
	 * `session.*` command uses. The queue item stays in flight until the handler
	 * publishes its result, so a queued prompt cannot overtake it.
	 */
	private executeQueueCommand(record: TabRecord, item: TabQueueItem): { ok: boolean; message?: string } {
		const command = item.command;
		if (!command) {
			return { ok: false, message: '排队项不是命令' };
		}
		const payload: Record<string, unknown> = {};
		if (command === '/undo' && item.commandArgs?.messageId) {
			payload.messageId = item.commandArgs.messageId;
		}
		if (command === '/fork') {
			payload.sourceTabId = record.getTabId().value;
			payload.targetTabId = item.commandArgs?.targetTabId ?? `tab-fork-${item.id}`;
		}
		if (command === '/compact' && item.model) {
			// The model was frozen when the command was queued.
			payload.model = item.model;
		}

		const tabCommand = new TabCommand(record.getTabId(), queueCommandType(command), item.id, payload);
		// `compact()` creates the transcript record itself: the view renders the
		// running card from the host snapshot, not from a command-plane event.

		switch (command) {
			case '/compact':
				this.sessionCommandHandler.compact(tabCommand);
				break;
			case '/undo':
				this.sessionCommandHandler.revert(tabCommand);
				break;
			case '/redo':
				this.sessionCommandHandler.unrevert(tabCommand);
				break;
			case '/fork':
				void this.sessionCommandHandler.fork(tabCommand);
				break;
			case '/share':
				this.sessionCommandHandler.share(tabCommand);
				break;
			case '/unshare':
				this.sessionCommandHandler.unshare(tabCommand);
				break;
			default:
				return { ok: false, message: `不支持的命令：${command}` };
		}
		return { ok: true };
	}

	/**
	 * Publish one command result to the views and to the queue.
	 *
	 * <p>The queue item stays in flight until this event, so routing happens
	 * before the webview is told anything; a queued prompt can only start after
	 * the command really finished.</p>
	 */
	private publishCommandResult(event: TabEvent): void {
		let record: TabRecord | null = null;
		try {
			record = this.registry.get(TabId.of(event.tabId));
		} catch {
			record = null;
		}
		const routed = record ? event.withEpoch(record.getEpoch()) : event;
		this.eventRouter.publish(routed);
		if (record) {
			this.routeQueueCommandResult(record, routed);
		}
	}

	/** Route one command result event to the queue item that asked for it. */
	private routeQueueCommandResult(record: TabRecord, event: TabEvent): void {
		const payload = event.payload ?? {};
		const requestId = typeof payload.requestId === 'string' ? payload.requestId : undefined;
		switch (event.type) {
			case 'session.compact.done':
				this.queuePump.onCommandSettled(record, ['/compact'], requestId, true);
				break;
			case 'session.compact.failed':
				this.queuePump.onCommandSettled(record, ['/compact'], requestId, false, queueFailure(payload));
				break;
			case 'revert.changed':
				if (requestId) {
					this.queuePump.onCommandSettled(record, ['/undo', '/redo'], requestId, true);
				}
				break;
			case 'session.revert.failed':
				this.queuePump.onCommandSettled(record, ['/undo', '/redo'], requestId, false, queueFailure(payload));
				break;
			case 'session.fork.bound': {
				const sourceId = typeof payload.sourceTabId === 'string' ? payload.sourceTabId : '';
				const sourceRecord = sourceId ? this.registry.get(TabId.of(sourceId)) : record;
				if (sourceRecord) {
					this.queuePump.onCommandSettled(sourceRecord, ['/fork'], requestId, true);
				}
				break;
			}
			case 'session.fork.failed':
				this.queuePump.onCommandSettled(record, ['/fork'], requestId, false, queueFailure(payload));
				break;
			case 'session.share.done':
				this.queuePump.onCommandSettled(record, ['/share'], requestId, true);
				break;
			case 'session.share.failed':
				this.queuePump.onCommandSettled(record, ['/share'], requestId, false, queueFailure(payload));
				break;
			case 'session.unshare.done':
				this.queuePump.onCommandSettled(record, ['/unshare'], requestId, true);
				break;
			case 'session.unshare.failed':
				this.queuePump.onCommandSettled(record, ['/unshare'], requestId, false, queueFailure(payload));
				break;
			default:
				break;
		}
	}

	/**
	 * Wire the sender owned by the window dispatcher (SessionHandler). Until it
	 * is set the pump keeps items queued instead of sending them elsewhere.
	 */
	setTabSender(sender: TabSender | null): void {
		this.tabSender = sender;
		this.queuePump.drainAll();
	}

	/** User hit stop: keep the queue, but wait for an explicit resume. */
	pauseTabQueue(tabId: string): void {
		try {
			const record = this.registry.get(TabId.of(tabId));
			if (record) {
				this.queuePump.pause(record);
			}
		} catch {
			// unknown tab: nothing to pause
		}
	}

	private registerContextCommands(): void {
		// @ 文件补全候选：结果按 tab 回到发起请求的那个 tab。
		this.commandRouter.register('files.list', (cmd, record) => {
			void this.fileCommandHandler.list(cmd, record);
		});
	}

	private registerSessionRuntimeCommands(): void {
		// 在同一个 tab 内开新对话（/clear、新建对话按钮）：保留 tab，重置会话与绑定。
		this.commandRouter.register('session.new', () => {
			if (!this.sessionManager) {
				PluginFileLogger.warn('ChatWindow', 'session.new ignored: no session manager bound');
				return;
			}
			this.sessionManager.createNewSession();
		});
		// 把历史会话装进目标 tab：先绑定，再交给 HistoryHandler 抓取并回放。
		this.commandRouter.register('session.load', (cmd, record) => {
			const sessionId = cmd.string('sessionId');
			if (!record || !sessionId) {
				return;
			}
			const session = this.switchActiveTabSession(sessionId);
			if (!session) {
				PluginFileLogger.warn(
					'ChatWindow',
					`session.load could not bind ${sessionId} to tab ${record.getTabId().value}`,
				);
				return;
			}
			if (this.options.loadSession) {
				// 显式声明这是历史会话加载：即使上方已先绑定 sessionId，也要从
				// opencode 拉取该会话的权威状态（agent / model / variant）。
				this.options.loadSession(sessionId, { restoreSessionState: true });
			} else {
				// No loader: nothing will ever report the transcript as loaded,
				// so the tab must not stay parked in LOADING_HISTORY.
				this.markHistoryLoaded(sessionId);
				this.replayTab(record);
			}
			const title = cmd.string('title');
			if (title) {
				record.getSettings().applyAutoTitle(title);
			}
		});
		// 磁盘分页：把该 tab 更早的一页历史前插到同一个会话。
		// 归属只看 tab 自己绑定的会话，不看「当前活跃会话」；重复点击与过期
		// 响应由会话侧的历史窗口（generation）拦截。
		this.commandRouter.register('session.loadEarlier', (cmd, record) => {
			if (!record) {
				return;
			}
			const sessionId = cmd.string('sessionId') || record.getSessionIdString() || '';
			if (!sessionId || !this.options.loadEarlierMessages) {
				return;
			}
			this.options.loadEarlierMessages(sessionId);
		});
		// 视图落后于记录账本：用宿主内存里的账本回一份完整文档，不读引擎。
		this.commandRouter.register('transcript.request', (cmd, record) => {
			if (record) {
				this.republishTranscript(record, cmd.string('requestId'));
			}
		});
		// per-tab 权限模式：webview 切模式时按会话定向写入该 tab。
		this.commandRouter.register('settings.mode', (cmd, record) => {
			const mode = cmd.string('mode');
			if (!record || !mode || !isValidPermissionMode(mode)) {
				return;
			}
			record.getSettings().setPermissionMode(mode);
			record.getSession()?.state.setPermissionMode(mode);
		});
		// per-tab 模型选择：写到目标 tab，不影响别的 tab。
		// `silent` 表示这是切 tab 时回放该 tab 自己的模型，不是用户的新选择——
		// 宿主据此不清空该会话的上下文用量（否则两个不同模型的 tab 来回切，
		// 用量环会每次归零）。
		this.commandRouter.register('settings.model', (cmd, record) => {
			const model = cmd.string('model');
			if (!record || !model) {
				return;
			}
			record.getSettings().setModel(model);
			const session = record.getSession();
			if (!session) {
				return;
			}
			const previousModel = session.getState().getModel();
			session.getState().setModel(model);
			if (!cmd.boolean('silent') && previousModel !== model) {
				// 上下文额度是模型自身的属性：换了模型必须重推用量，
				// 否则用量环停在旧模型的分母上。
				session.republishUsageAfterModelChange();
			}
		});
		// per-tab 推理力度。
		this.commandRouter.register('settings.reasoning', (cmd, record) => {
			const effort = cmd.string('reasoningEffort');
			if (!record || !effort) {
				return;
			}
			record.getSettings().setReasoningEffort(effort);
			record.getSession()?.getState().setReasoningEffort(effort);
		});
	}

	private registerAttachmentCommands(): void {
		this.commandRouter.register('attachment.prepare', (cmd, record) => {
			this.attachmentCommandHandler.prepare(cmd, record);
		});
		this.commandRouter.register('attachment.chunk', (cmd, record) => {
			this.attachmentCommandHandler.chunk(cmd, record);
		});
		this.commandRouter.register('attachment.complete', (cmd, record) => {
			this.attachmentCommandHandler.complete(cmd, record);
		});
		this.commandRouter.register('attachment.abort', (cmd, record) => {
			this.attachmentCommandHandler.abort(cmd, record);
		});
	}

	/**
	 * 接管会话层：让 `context.getSession()` / `sessionManager.getActiveSession()`
	 * 解析到**活跃 tab 自己的会话**，并让新对话 / 切历史落在活跃 tab 上。
	 *
	 * 注入了 resolver 之后 SessionManager 内部那个本地实例只作为兜底存在。
	 */
	bindSessionManager(sessionManager: SessionManager): void {
		this.sessionManager = sessionManager;
		sessionManager.setSessionResolver(() => this.ensureActiveTabSession());
		sessionManager.setSessionLookup((sessionId) => {
			const record = this.registry.findBySession(sessionId);
			return record?.getSession() ?? null;
		});
		sessionManager.setActiveSessionReplacer((sessionId) => this.switchActiveTabSession(sessionId));
	}

	/**
	 * sessionId → tabId（未决弹窗归属用）。
	 * 会话还没绑定时退回活跃 tab —— 首次发送创建的会话就是这样。
	 */
	resolveTabIdForSession(sessionId: string | null): string | null {
		if (sessionId) {
			const owner = this.registry.findBySession(sessionId);
			if (owner) {
				return owner.getTabId().value;
			}
		}
		return this.registry.getActiveTabId()?.value ?? null;
	}

	/**
	 * The tab registry/session factory surface used by window-level handlers.
	 *
	 * <p>Handlers such as SessionHandler receive only IDs; they resolve the tab
	 * through this context instead of reading the active session. The injected
	 * callbacks are the single bridge between the idea-shaped dispatcher and
	 * this window's per-tab resources.</p>
	 */
	createTabSessionContext(): TabSessionContext {
		const recordOf = (tabId: string): TabRecord | null => {
			if (!tabId) { return null; }
			try {
				return this.registry.get(TabId.of(tabId));
			} catch {
				return null;
			}
		};
		return {
			getSessionForTab: (tabId) => recordOf(tabId)?.getSession() ?? null,
			createSessionForTab: (tabId) => {
				const record = recordOf(tabId);
				return record ? this.ensureTabSession(record) : null;
			},
			getSessionBySessionId: (sessionId) => this.registry.findBySession(sessionId)?.getSession() ?? null,
			getTabIdForSession: (sessionId) => this.registry.findBySession(sessionId)?.getTabId().value ?? null,
			getCwdForTab: (tabId) => recordOf(tabId)?.getCwd() ?? null,
			getSendSettings: (tabId) => {
				const record = recordOf(tabId);
				if (!record) { return null; }
				const settings = record.getSettings();
				return {
					model: settings.getModel(),
					permissionMode: settings.getPermissionMode(),
					reasoningEffort: settings.getReasoningEffort(),
				};
			},
			resolveAttachment: (tabId, attachmentId) => {
				const resolved = this.attachments.resolve(tabId, attachmentId);
				const data = this.attachments.readBase64(tabId, attachmentId);
				if (!resolved || data == null) { return null; }
				return { data, fileName: resolved.fileName, mediaType: resolved.mediaType };
			},
			setTabAutoOpenFileEnabled: (tabId, enabled) => {
				recordOf(tabId)?.getSettings().setAutoOpenFileEnabled(enabled);
			},
			pauseQueue: (tabId) => this.pauseTabQueue(tabId),
			markHistoryLoaded: (sessionId) => this.markHistoryLoaded(sessionId),
		};
	}

	/**
	 * The session's history is in: release the tab from {@code LOADING_HISTORY}
	 * and let its outbox run.
	 *
	 * <p>Attaching a history session parks the tab in {@code LOADING_HISTORY},
	 * and the pump refuses to send while it is there. Idea completes that
	 * lifecycle in {@code markHistoryLoaded}; without it a message queued after
	 * picking a session from history waited forever.</p>
	 */
	private markHistoryLoaded(sessionId: string): void {
		if (!sessionId) {
			return;
		}
		const record = this.registry.findBySession(sessionId);
		if (!record || record.isClosed()) {
			return;
		}
		const restoredMode = record.getSession()?.state.getPermissionMode();
		if (restoredMode && restoredMode.trim().length > 0) {
			record.getSettings().setPermissionMode(restoredMode);
		}
		this.registry.markBound(record.getTabId());
		// Anything queued while the transcript was still loading may go now.
		this.queuePump.onTabIdle(record);
		this.publishQueueState(record);
	}

	/**
	 * 把语义事件投给某个 tab（§10.9 的 `files.undo` 等）。
	 *
	 * 事件带上 tab 的 epoch：webview 侧会丢掉比当前绑定更早的事件，
	 * 避免一次 reattach 之前的迟到结果覆盖新会话。`tabId` 为空时走全局
	 * lane——会话尚未绑定 tab 的 prompt 仍然要送达（webview 按 sessionId
	 * 找归属，找不到就在当前视图弹出）。
	 */
	publishTabEvent(
		type: string,
		tabId: string,
		payload: Record<string, unknown>,
		options?: { legacy?: boolean; sessionId?: string | null },
	): void {
		const record = tabId ? this.registry.get(TabId.of(tabId)) : null;
		this.eventRouter.publish(
			new TabEvent({
				type,
				tabId,
				epoch: record?.epoch ?? 0,
				sessionId: options?.sessionId ?? record?.getSessionIdString() ?? null,
				payload,
				legacy: options?.legacy,
			}),
		);
	}


	/**
	 * Re-address a session-scoped event to the tab that owns its session.
	 *
	 * <p>The webview routes by `tabId` only and never reverse-looks-up a session
	 * to guess "the tab on screen". A publisher that only knows the session
	 * (daemon-side todo state, a stale adapter after a rebind) is fixed here, at
	 * the one place every tab-owned event passes through.</p>
	 */
	private reAddressToOwner(event: TabEvent): TabEvent {
		if (!event.sessionId) {
			return event;
		}
		const owner = this.registry.findBySession(event.sessionId);
		if (!owner || owner.isClosed()) {
			return event;
		}
		return event.withTabId(owner.getTabId().value);
	}

	/**
	 * Apply an engine title to the tab that owns `event.sessionId`.
	 *
	 * <p>Mirror of idea's `applyTitleEvent`: `applyAutoTitle` is the AUTO path,
	 * so a late engine event can never undo a user rename. The event is then
	 * re-addressed to the real owner so the webview updates the same tab the
	 * host just wrote, even when the adapter that carried the title is stale.</p>
	 */
	private applyTitleEvent(event: TabEvent): TabEvent {
		const rawTitle = event.payload?.title;
		if (!event.sessionId || typeof rawTitle !== 'string') {
			return event;
		}
		const title = rawTitle.replace(/[\r\n]+/g, ' ').trim();
		if (!title || isEnginePlaceholderTitle(title)) {
			return event;
		}
		// A title belongs to the session, not to whichever adapter happened to
		// carry it. The adapter's tab id is only a fallback for a title that
		// arrives before the session is bound.
		const owner = this.registry.findBySession(event.sessionId)
			?? this.registry.get(TabId.of(event.tabId));
		if (!owner || owner.isClosed()) {
			return event;
		}
		const addressed = event.withTabId(owner.getTabId().value);
		if (owner.getSettings().applyAutoTitle(title)) {
			PluginFileLogger.info(
				'ChatWindow',
				`tab.title.changed tab=${owner.getTabId().value} session=${event.sessionId} title="${title}"`,
			);
		}
		return addressed;
	}

	/** Publish a named event owned by one tab (used by replay / lifecycle paths). */
	private publishRecordEvent(record: TabRecord, type: string, payload: Record<string, unknown>): void {
		record.getEventSink()(new TabEvent({
			type,
			tabId: record.getTabId().value,
			epoch: 0,
			sessionId: record.getSessionIdString(),
			payload,
			legacy: false,
		}));
	}

	/** `message.error` is global UI (a toast), so every view shows it once. */
	private publishTabError(record: TabRecord, message: string): void {
		// `data` (not `message`) keeps the legacy string contract: the
		// dispatcher unwraps a single `{ data: string }` payload, so
		// `addErrorMessage` receives text instead of an object.
		this.publishRecordEvent(record, 'message.error', { data: message });
	}

	/**
	 * Legacy target for the session's `window.<fn>` fallback.
	 *
	 * <p>Tab sessions always get a named event sink, so this target is never used
	 * for their data; it remains for single-session callers and for a handler
	 * that has not been migrated yet. There is deliberately no active-tab
	 * filtering here: dropping a background tab's event was the bug.</p>
	 */
	private createLegacyTarget(): JsTarget {
		return {
			callJavaScript: (fn, ...args) => this.broadcast(fn, ...args),
		};
	}

	/** 广播到所有存活视图（全局瞬时提示等非状态事件）。 */
	private broadcast(functionName: string, ...args: string[]): void {
		for (const channel of this.viewRegistry.allChannels()) {
			if (!channel.isDisposed()) {
				channel.callJavaScript(functionName, ...args);
			}
		}
	}

	private createSessionForTab(cwd: string, tabId: TabId): OpenCodeSession | null {
		const create = this.options.createSession;
		if (!create) {
			return null;
		}
		const session = create(
			this.createLegacyTarget(),
			() => {
				// 是否携带文件上下文只由 tab 决定：初值在创建时已快照，
				// 之后全局设置的变化不会回写已有 tab。
				const record = this.registry.get(tabId);
				return record ? record.getSettings().isAutoOpenFileEnabled() : false;
			},
			(event) => {
				// Named data plane: every session event is addressed to this tab
				// and goes through the per-tab lane scheduler.
				const record = this.registry.get(tabId);
				record?.getEventSink()(event);
			},
		);
		if (!session) {
			return null;
		}
		if (cwd) {
			session.state.setCwd(cwd);
		}
		this.options.configureSession?.(session);
		this.watchSessionBinding(tabId, session);
		return session;
	}

	/**
	 * 等服务端分配会话 id 后把 binding 写进 registry。
	 *
	 * 首次发送前 tab 处于「有会话、无 id」的 CREATING 态；id 由 opencode 在
	 * 第一轮 prompt 建立会话后下发，此时才成为可寻址的 canonical session。
	 */
	private watchSessionBinding(tabId: TabId, session: OpenCodeSession): void {
		this.bindingUnsubs.get(tabId.value)?.();

		const assigned = session.state.getSessionId();
		if (assigned) {
			this.bindTabSession(tabId, session, assigned);
		}

		const off = session.state.onSessionIdAssigned((sessionId) => {
			this.bindTabSession(tabId, session, sessionId);
		});
		this.bindingUnsubs.set(tabId.value, off);
	}

	private bindSessionSink(sessionId: string, session: OpenCodeSession): void {
		if (!sessionId || !session || !this.options.daemon) {
			return;
		}
		this.options.daemon.registerSessionSink(sessionId, {
			onLine: (line) => session.processLine(line),
		});
	}

	private unbindSessionSink(sessionId: string): void {
		if (!sessionId || !this.options.daemon) {
			return;
		}
		this.options.daemon.unregisterSessionSink(sessionId);
	}

	private bindTabSession(tabId: TabId, session: OpenCodeSession, sessionId: string): void {
		const record = this.registry.get(tabId);
		if (!record || record.isClosed()) {
			return;
		}
		const boundSession = record.getSession() ?? session;
		const boundAdapter = record.getAdapter() ?? boundSession.getAdapter();
		const boundCoalescer = record.getCoalescer() ?? boundSession.getAdapter().getCoalescer();

		// 身份、会话、ledger、epoch 只以 tab 的快照为单位写入数据平面：
		// 逐字段写入会让一次 rebind 期间发布的帧带上混合身份。
		const syncRef = (): void => {
			if (boundCoalescer) {
				boundCoalescer.setRef(record.streamRef());
			}
		};

		const previousSessionId = record.getSessionIdString();
		if (previousSessionId && previousSessionId !== sessionId) {
			// A late rebinding (another session took the tab over) must not
			// deliver the previous conversation's queue into this one.
			this.dropQueueForSessionSwitch(record);
			this.unbindSessionSink(previousSessionId);
			this.registry.release(tabId);
		}

		if (previousSessionId === sessionId) {
			syncRef();
			return;
		}

		try {
			this.registry.bind(
				tabId,
				sessionId,
				boundSession,
				boundAdapter,
				boundCoalescer,
			);
			// bind() changes the session, the ledger and the epoch together; the
			// data plane receives one consistent snapshot.
			syncRef();
			this.bindSessionSink(sessionId, boundSession);
			this.options.onSessionBound?.(tabId.value, sessionId);
			// 同步通知前端当前 tab 的 sessionId（如目录不匹配重置或新会话生成）
			this.publishRecordEvent(record, 'session.bound', { sessionId });
		} catch (err) {
			PluginFileLogger.warn(
				'ChatWindow',
				`failed to bind session ${sessionId} to tab ${tabId.value}: ${String(err)}`,
			);
		}
	}

	/**
	 * Bind a forked session to the tab the webview reserved for it.
	 *
	 * <p>The target tab is created before the fork returns, so the session is
	 * already owned when the webview's `session.fork.bound` handler asks to load
	 * it. The source tab is not touched.</p>
	 */
	private bindForkedSession(targetTabId: string, newSessionId: string): void {
		const tabId = TabId.of(targetTabId);
		const existing = this.registry.get(tabId);
		if (existing?.getSessionIdString()) {
			PluginFileLogger.info('ChatWindow', `fork target ${targetTabId} is already bound; ignoring`);
			return;
		}
		const cwd = existing?.getCwd() || this.fallbackWorkingDirectoryResolver() || '';
		try {
			const record = this.sessionFactory.attachSession(tabId, newSessionId, cwd, (session) => {
				if (cwd) {
					session.state.setCwd(cwd);
				}
				this.options.configureSession?.(session);
			});
			this.options.onSessionBound?.(targetTabId, newSessionId);
			PluginFileLogger.info('ChatWindow', `Fork bound: tab=${targetTabId}, ses=${newSessionId}`);
		} catch (err) {
			PluginFileLogger.warn(
				'ChatWindow',
				`failed to bind forked session ${newSessionId} to tab ${targetTabId}: ${String(err)}`,
			);
		}
	}

	/** Inject/replace the window-level dispatcher (also used by tests). */
	setWindowCommandDispatcher(dispatcher: (type: string, payload: Record<string, unknown>) => boolean): void {
		this.options.dispatchWindowCommand = dispatcher;
	}

	/** 拿到（必要时创建）某个 tab 的会话。 */
	ensureTabSession(record: TabRecord): OpenCodeSession | null {
		const existing = record.getSession();
		if (existing) {
			return existing;
		}
		if (!this.options.createSession) {
			return null;
		}
		const cwd = record.getCwd() || this.fallbackWorkingDirectoryResolver() || '';
		const prepared = this.sessionFactory.prepare(record.getTabId(), cwd);
		return prepared.session;
	}

	/** 活跃 tab 的会话；没有 tab 或未装配会话工厂时返回 null（调动方回退单会话语义）。 */
	ensureActiveTabSession(): OpenCodeSession | null {
		const tabId = this.registry.getActiveTabId();
		if (!tabId) {
			return null;
		}
		const record = this.registry.get(tabId);
		return record ? this.ensureTabSession(record) : null;
	}

	/** INV-7：缺失身份被丢弃的次数（诊断面板/日志使用）。 */
	getUnattributedCount(): number {
		return this.unattributedCount;
	}

	/**
	 * daemon 恢复：死亡期间保留下来的排队消息现在可以继续发送。
	 *
	 * <p>没有 this 触发时，队列只能等新事件（enqueue / settle / idle）才被唤醒，
	 * 一个在 daemon 重启期间静默的 tab 会一直停在那里。</p>
	 */
	handleDaemonReady(): void {
		this.queuePump.drainAll();
	}

	/**
	 * daemon 意外退出/重启：所有进行中的 turn 都不可能再完成。
	 *
	 * <p>宿主会话状态先归零（replay 时不会再把 loading 带回来），活跃视图再收一次
	 * `onStreamEnd`，让前端立刻清掉流式指示；后台 tab 切回时由 replayTab 回放。</p>
	 */
	handleDaemonDied(): void {
		for (const record of this.registry.liveTabs()) {
			const session = record.getSession();
			if (!session) {
				continue;
			}
			session.state.setLoading(false);
			session.state.setBusy(false);
		}
		// Settle every tab, not just the one on screen: a background turn also
		// dies with the daemon, and its record must not keep a spinner forever.
		for (const record of this.registry.liveTabs()) {
			if (!record.getSession()) {
				continue;
			}
			// The in-flight item was already accepted by the server; the turn
			// just died with it. Pending items stay queued for the next daemon.
			record.queue.complete();
			record.queue.setCompacting(false);
			this.publishQueueState(record);
			this.publishRecordEvent(record, 'turn.ended', { reason: 'daemon_restart' });
		}
	}

	/**
	 * 把某个 tab 的状态回放到视图（切 tab / 视图重建）。
	 *
	 * 切 tab / 视图重建时，用该 tab 自己的 coalescer 冲刷一份快照，并补齐身份、
	 * loading、revert 与终态信号。全程命名事件，其他视图只会更新自己的 tab 记录。
	 */
	replayTab(record: TabRecord): void {
		const session = record.getSession();

		if (!session) {
			this.publishRecordEvent(record, 'session.cleared', { barrier: 0 });
			this.publishRecordEvent(record, 'session.bound', { sessionId: '' });
			this.publishRecordEvent(record, 'session.loading', { loading: false });
			this.publishRecordEvent(record, 'revert.changed', { state: JSON.stringify({ hasRevert: false }) });
			this.publishReplayLoaded(record);
			this.publishQueueState(record);
			return;
		}

		const state = session.state;
		const coalescer = record.getCoalescer() ?? session.getAdapter().getCoalescer();
		const barrier = coalescer.resetStreamState();
		// Replaying a tab whose turn is still running must restore the streaming
		// state that `resetStreamState` just dropped. Without it the coalescer
		// falls back to a fixed interval with no payload-based backoff — the
		// "slower after switching tabs" symptom on long conversations.
		if (state.getLiveAssistant() != null) {
			coalescer.onStreamStart();
		}
		this.publishRecordEvent(record, 'session.cleared', { barrier });
		// 回放的是「已确认窗口 + 草稿」：切回一个还在生成的 tab 时，草稿必须
		// 同时到达，否则视图只能靠位置/文本把它接回列表（重复显示的来源）。
		const replayWindow = state.getMessageWindow();
		// The view gets the ledger document, not a legacy window snapshot.
		// `flush()` only publishes the legacy snapshot, so the record document
		// must be republished explicitly: `session.cleared` above reset the
		// view's `TranscriptDoc`, and without this the tab stays empty until
		// the next engine fact. This mirrors IDEA's `republishTranscript`.
		coalescer.enqueue(replayWindow.confirmed, state.getWindowBaseIndex(), replayWindow.live);
		coalescer.flush();
		this.republishTranscript(record);

		this.publishRecordEvent(record, 'session.bound', { sessionId: state.getSessionId() ?? '' });
		// 按 tab 的模型 / 权限模式 / 推理力度：切回该 tab 时选择器必须回到它自己的值，
		// 否则 A 的选择会被 B 覆盖（§10.4/§10.5/§10.6 的「A/B 独立」判据）。
		this.publishRecordEvent(record, 'tab.state', {
			state: JSON.stringify({
				model: state.getModel(),
				permissionMode: state.getPermissionMode(),
				reasoningEffort: state.getReasoningEffort(),
			}),
		});
		const turnStart = state.getActiveTurnStartTime();
		this.publishRecordEvent(record, 'session.loading', {
			loading: state.isLoading(),
			turnStartTime: turnStart ?? null,
		});
		const revert = state.getRevertState();
		this.publishRecordEvent(record, 'revert.changed', {
			state: JSON.stringify(revert ? { hasRevert: true, messageId: revert.messageID } : { hasRevert: false }),
		});
		this.publishReplayLoaded(record);
		this.publishQueueState(record);
	}

	/**
	 * Push a tab's record ledger as a full document.
	 *
	 * <p>The answer to {@code transcript.request} and the replay path after
	 * {@code session.cleared}. The source is the host's ledger, so a view that
	 * reloaded or fell behind is restored without an engine read.</p>
	 */
	private republishTranscript(record: TabRecord, requestId?: string | null): void {
		const session = record.getSession();
		if (!session) {
			return;
		}
		// Older session implementations (and lightweight tests) may not own a
		// record ledger yet; there is nothing to republish in that case.
		const log = typeof session.getTranscriptLog === 'function' ? session.getTranscriptLog() : null;
		if (!log) {
			return;
		}
		// A full copy supersedes whatever stage was pending.
		log.consumeFullReload();
		log.drainChanges();
		record.getEventSink()(new TabEvent({
			type: 'transcript.open',
			tabId: record.getTabId().value,
			epoch: record.getEpoch(),
			sessionId: record.getSessionIdString(),
			seq: null,
			payload: {
				engineEpoch: session.getEngineEpoch(),
				tabEpoch: record.getEpoch(),
				revision: log.revision(),
				loadedFrom: log.loadedFrom(),
				hasEarlier: log.hasEarlier(),
				records: log.records(),
				...(requestId ? { requestId } : {}),
			},
			legacy: false,
		}));
	}

	/**
	 * 回放结束时宣布「这个 tab 的转录已就绪」。
	 *
	 * <p>正在抓取历史的 tab 还没有就绪：它自己的 {@code session.loaded} 由
	 * {@code completeSessionLoad} 在消息真的到达后发出。若在这里提前宣布，
	 * webview 会当成「历史已到」，把刚打开的会话的加载指示条收掉——用户看到
	 * 的就是「橙色条闪一下就没了」。</p>
	 */
	private publishReplayLoaded(record: TabRecord): void {
		if (record.getState() === TabState.LOADING_HISTORY) {
			return;
		}
		this.publishRecordEvent(record, 'session.loaded', {});
	}

	/**
	 * 在活跃 tab 内换会话（新对话 / 切历史）。
	 *
	 * `sessionId === null` = 新对话；否则 = 绑到已有会话（`session.load` / 历史切换）。
	 * 两种情况都先释放本 tab 的旧绑定：`TabRegistry.bind` 在「已绑到别的会话」时会
	 * 抛错，不释放就只能回退成单会话语义（内容落到孤儿会话上，UI 什么都不显示）。
	 */
	switchActiveTabSession(sessionId: string | null): OpenCodeSession | null {
		const tabId = this.registry.getActiveTabId();
		if (!tabId) {
			return null;
		}
		const record = this.registry.get(tabId);
		if (!record || !this.options.createSession) {
			return null;
		}

		const previous = record.getSession();
		const previousSessionId = record.getSessionIdString();
		const cwd = record.getCwd() || this.fallbackWorkingDirectoryResolver() || '';

		if (sessionId) {
			if (previousSessionId && previousSessionId === sessionId) {
				// 已经就绑在这个会话上：不重建（重建会丢掉正在进行的流与状态）。
				return previous;
			}
			// A queued message belongs to the conversation it was written in. The
			// tab is about to show another one: drop the queue instead of
			// delivering it into the new conversation.
			this.dropQueueForSessionSwitch(record);
			if (previousSessionId) {
				this.dropBinding(tabId);
			}
			try {
				const attached = this.sessionFactory.attachSession(tabId, sessionId, cwd);
				const session = attached.getSession();
				if (previous && previous !== session) {
					previous.dispose();
				}
				return session;
			} catch (err) {
				PluginFileLogger.warn('ChatWindow', `attach session failed: ${String(err)}`);
				return null;
			}
		}

		// 新对话：解除绑定后挂一个全新会话。
		this.dropQueueForSessionSwitch(record);
		this.dropBinding(tabId);
		const created = this.createSessionForTab(cwd, tabId);
		if (!created) {
			return null;
		}
		record.attachPendingSession(created, created.getAdapter(), created.getAdapter().getCoalescer());
		if (previous && previous !== created) {
			previous.dispose();
		}
		return created;
	}

	/** 释放本 tab 的会话绑定（保留 tab 本身）。 */
	private dropBinding(tabId: TabId): void {
		this.bindingUnsubs.get(tabId.value)?.();
		this.bindingUnsubs.delete(tabId.value);
		this.registry.release(tabId);
	}

	/**
	 * Drop the tab's outbox because the tab is switching conversations.
	 * Returns true when something was actually discarded.
	 */
	private dropQueueForSessionSwitch(record: TabRecord): boolean {
		const dropped = this.queuePump.clearForSessionSwitch(record);
		if (dropped.length === 0) {
			return false;
		}
		this.releaseQueueAttachments(record.getTabId().value, dropped);
		return true;
	}

	registerView(viewId: string, channel: WebviewChannel): ViewRecord {
		const record = this.viewRegistry.register(viewId, channel);
		this.resyncView(viewId, channel);
		return record;
	}

	unregisterView(viewId: string): void {
		this.viewRegistry.unregister(viewId);
	}

	resyncView(viewId: string, channel: WebviewChannel): void {
		const snapshots = this.registry.snapshots().map((s) => s.toJson());
		const activeTabId = this.registry.getActiveTabId()?.value || null;
		const promptHostId = this.viewRegistry.getPromptHostId();

		const payload = {
			tabs: snapshots,
			activeTabId,
			promptHostId,
			viewId,
		};

		channel.postRaw({
			type: 'host.events',
			batch: [
				{
					v: 2,
					type: 'tab.resync',
					fn: 'onTabResync',
					tabId: activeTabId || '',
					epoch: 0,
					payload,
				},
			],
		});

		// 视图重建后只有 tab 列表、没有消息：把活跃 tab 的状态补一遍，
		// 否则侧边栏隐藏再显示会得到「tab 在、内容是空」的状态。
		const active = this.registry.getActiveTabId();
		const record = active ? this.registry.get(active) : null;
		if (record) {
			this.replayTab(record);
		}
		// Queues are host state, so every tab's projection is restored here,
		// not just the visible one (the tab strip shows their badges).
		this.queuePump.publishAll();
	}

	rejectCommand(viewId: string, tabId: string, requestId: string, code: CommandRejectCode, message: string): void {
		PluginFileLogger.warn('ChatWindow', `Command rejected [${code}] view=${viewId} tab=${tabId} req=${requestId}: ${message}`);
		const view = this.viewRegistry.get(viewId);
		if (!view) {return;}
		view.channel.postRaw({
			type: 'host.events',
			batch: [
				{
					v: 2,
					type: 'command.rejected',
					fn: 'onCommandRejected',
					tabId,
					epoch: 0,
					payload: { tabId, requestId, code, message },
				},
			],
		});
	}

	async handleViewCommand(viewId: string, rawMessage: unknown): Promise<void> {
		if (!rawMessage || typeof rawMessage !== 'object') {return;}

		const { command, reject } = HostCommand.parse(rawMessage);
		if (reject) {
			this.rejectCommand(viewId, reject.tabId, reject.requestId, reject.code, reject.message);
			return;
		}
		if (!command) {return;}

		const type = command.type;
		PluginFileLogger.info('ChatWindow', `handleViewCommand: type=${type} tab=${command.tabId?.value} req=${command.requestId} view=${viewId}`);

		// 1. View lifecycle
		if (type === 'view.ready') {
			const view = this.viewRegistry.get(viewId);
			if (view) {
				this.resyncView(viewId, view.channel);
			}
			// 视图重新挂载后目录可能已经变化（设置页新增 agent / 配置热载）。
			this.options.requestAgents?.();
			return;
		}

		// 视图切换（chat / history / settings）：宿主只做广播，页面状态由各视图自持。
		if (type === 'view.navigate') {
			const view = typeof command.payload.view === 'string' ? command.payload.view : '';
			if (!view) {return;}
			this.eventRouter.publish(
				new TabEvent({
					type: 'view.navigate',
					tabId: this.registry.getActiveTabId()?.value || '',
					epoch: 0,
					payload: { view, sourceViewId: viewId },
				}),
			);
			return;
		}

		// 窗口级命令：不针对任何 tab（导出/下载），必须在 tab 路由之前处理，
		// 否则会被当成「缺 tabId」直接拒掉。
		if (type === 'save_json') {
			const content = typeof command.payload.content === 'string' ? command.payload.content : '';
			const filename = typeof command.payload.filename === 'string' ? command.payload.filename : '';
			this.options.saveText?.(content, filename);
			return;
		}

		if (type === 'view.focus') {
			const focused = command.payload.focused === true;
			this.viewRegistry.setFocused(viewId, focused);
			return;
		}

		// 2. Request deduplication (if requestId is present)
		if (command.requestId && !this.deduplicator.checkAndRecord(command.requestId)) {
			PluginFileLogger.warn('ChatWindow', `Duplicate requestId rejected: ${command.requestId}`);
			this.rejectCommand(
				viewId,
				command.tabId?.value || '',
				command.requestId,
				CommandRejectCode.DUPLICATE_REQUEST,
				`Duplicate requestId: ${command.requestId}`,
			);
			return;
		}

		// Window-level commands that belong to the chat instance, not a tab.
		if (type === 'agents.list') {
			this.options.requestAgents?.();
			return;
		}

		// 3. Tab-scoped commands. The router owns only the commands it was
		// registered for; everything else goes to the window dispatcher, exactly
		// like idea's TabCommandRouter + MessageDispatcher split.
		if (this.commandRouter.handles(type)) {
			if (type === 'tab.create') {
				if (!command.tabId) {
					this.unattributedCount += 1;
					this.rejectCommand(viewId, '', command.requestId, CommandRejectCode.MISSING_TAB_ID,
						'Command tab.create requires a target tab');
					return;
				}
				const tabCmd = TabCommand.of(command.tabId.value, type, command.requestId, command.payload);
				await this.commandRouter.route(tabCmd);
				return;
			}

			const targetTabId = command.tabId;
			if (!targetTabId) {
				this.unattributedCount += 1;
				this.rejectCommand(viewId, '', command.requestId, CommandRejectCode.MISSING_TAB_ID,
					`Command ${type} requires a target tab`);
				return;
			}

			const record = this.registry.get(targetTabId);
			if (!record) {
				this.rejectCommand(viewId, targetTabId.value, command.requestId,
					CommandRejectCode.TAB_NOT_FOUND, `Tab ${targetTabId.value} not found`);
				return;
			}

			// The envelope identity was merged into the payload. Verify it agrees
			// with the tab before a handler sees it.
			if (command.sessionId && record.getSessionId() && !command.sessionId.equals(record.getSessionId()!)) {
				this.rejectCommand(viewId, targetTabId.value, command.requestId,
					CommandRejectCode.SESSION_MISMATCH,
					`Session mismatch: command specifies ${command.sessionId.value} but tab is bound to ${record.getSessionIdString()}`);
				return;
			}

			const tabCmd = TabCommand.of(targetTabId.value, type, command.requestId, command.payload);
			const result = await this.commandRouter.route(tabCmd);
			if (result === TabCommandRouteResult.UNKNOWN_TAB) {
				this.rejectCommand(viewId, targetTabId.value, command.requestId,
					CommandRejectCode.TAB_NOT_FOUND, `Tab ${targetTabId.value} not found`);
			} else if (result === TabCommandRouteResult.UNKNOWN_COMMAND) {
				this.rejectCommand(viewId, targetTabId.value, command.requestId,
					CommandRejectCode.UNKNOWN_TYPE, `Command ${type} is not supported`);
			}
			return;
		}

		// 4. Window-level dispatcher (SessionHandler / WindowEventHandler /
		// PermissionHandler / ...). This is the idea path for session.send,
		// session.interrupt, commands.refresh, context.refresh and prompt replies.
		if (this.options.dispatchWindowCommand?.(type, command.payload)) {
			return;
		}

		this.rejectCommand(viewId, command.tabId?.value || '', command.requestId,
			CommandRejectCode.UNKNOWN_TYPE, `Unknown command type: ${type}`);
	}
}

/**
 * Normalize a `queue.enqueue` payload into a frozen item.
 *
 * <p>The tab and epoch are stamped here, not trusted from the wire: the item
 * belongs to the tab that accepted the command.</p>
 */
function parseQueueItem(raw: unknown, record: TabRecord): TabQueueItem | null {
	if (!raw || typeof raw !== 'object') {
		return null;
	}
	const data = raw as Record<string, unknown>;
	const id = typeof data.id === 'string' ? data.id.trim() : '';
	if (!id) {
		return null;
	}
	const command = data.command;
	if (command !== undefined && command !== null) {
		if (!isTabQueueCommand(command)) {
			return null;
		}
		const args: NonNullable<TabQueueItem['commandArgs']> = {};
		const rawArgs = data.commandArgs && typeof data.commandArgs === 'object'
			? data.commandArgs as Record<string, unknown>
			: {};
		if (typeof rawArgs.messageId === 'string' && rawArgs.messageId.trim()) {
			args.messageId = rawArgs.messageId.trim();
		}
		if (typeof rawArgs.targetTabId === 'string' && rawArgs.targetTabId.trim()) {
			args.targetTabId = rawArgs.targetTabId.trim();
		}
		return {
			id,
			text: typeof data.text === 'string' && data.text.trim() ? data.text : command,
			command,
			commandArgs: Object.keys(args).length > 0 ? args : undefined,
			model: typeof data.model === 'string' ? data.model : null,
			originSessionId: record.getSessionIdString(),
			originTabEpoch: record.getEpoch(),
			createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
		};
	}

	const text = typeof data.text === 'string' ? data.text : '';

	const attachments: NonNullable<TabQueueItem['attachments']> = [];
	if (Array.isArray(data.attachments)) {
		for (const entry of data.attachments) {
			if (!entry || typeof entry !== 'object') {
				continue;
			}
			const attachment = entry as Record<string, unknown>;
			const attachmentId = typeof attachment.attachmentId === 'string' ? attachment.attachmentId : '';
			if (!attachmentId) {
				continue;
			}
			attachments.push({
				attachmentId,
				fileName: typeof attachment.fileName === 'string' ? attachment.fileName : undefined,
				mediaType: typeof attachment.mediaType === 'string' ? attachment.mediaType : undefined,
			});
		}
	}

	const fileTags: NonNullable<TabQueueItem['fileTags']> = [];
	if (Array.isArray(data.fileTags)) {
		for (const entry of data.fileTags) {
			if (!entry || typeof entry !== 'object') {
				continue;
			}
			const tag = entry as Record<string, unknown>;
			if (typeof tag.displayPath === 'string' && typeof tag.absolutePath === 'string') {
				fileTags.push({ displayPath: tag.displayPath, absolutePath: tag.absolutePath });
			}
		}
	}

	if (!text.trim() && attachments.length === 0) {
		return null;
	}

	return {
		id,
		text,
		fileTags: fileTags.length > 0 ? fileTags : undefined,
		attachments: attachments.length > 0 ? attachments : undefined,
		permissionMode: typeof data.permissionMode === 'string' ? data.permissionMode : null,
		model: typeof data.model === 'string' ? data.model : null,
		reasoningEffort: typeof data.reasoningEffort === 'string' ? data.reasoningEffort : null,
		originSessionId: record.getSessionIdString(),
		originTabEpoch: record.getEpoch(),
		createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
	};
}

/** The `session.*` command a queued command maps to. */
const QUEUE_COMMAND_TYPES: Record<TabQueueCommand, string> = {
	'/compact': 'session.compact',
	'/undo': 'session.revert',
	'/redo': 'session.unrevert',
	'/fork': 'session.fork',
	'/share': 'session.share',
	'/unshare': 'session.unshare',
};

function queueCommandType(command: TabQueueCommand): string {
	return QUEUE_COMMAND_TYPES[command];
}

function queueFailure(payload: Record<string, unknown>): string | undefined {
	const value = payload.error ?? payload.data;
	return typeof value === 'string' && value.trim() ? value : undefined;
}
