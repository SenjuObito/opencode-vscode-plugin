import * as os from 'os';
import * as vscode from 'vscode';
import { TelemetryConfig } from '../common/config.js';
import { MetricsIdentity } from '../common/identity.js';
import { DayMetrics, MetricsStore, newDay } from './store.js';
import { MetricsUploader } from './uploader.js';

const TICK_MS = 60_000;
const TICKS_PER_FLUSH = 5;
const UPLOAD_RETRY_MS = 30 * 60 * 1000;

/**
 * In-memory counters plus the 60s heartbeat and the 17:00 upload. Every entry
 * point is a no-op when metrics are disabled.
 */
export class MetricsService {
	private day: DayMetrics;
	private timer: NodeJS.Timeout | null = null;
	private lastTickAt = Date.now();
	private ticksSinceFlush = 0;
	private nextUploadAttemptAt = 0;

	constructor(
		private readonly store: MetricsStore,
		private readonly identity: MetricsIdentity,
		private readonly uploader: MetricsUploader,
		private readonly config: TelemetryConfig,
		private readonly isActive: () => boolean,
	) {
		const today = todayKey();
		store.recover(today);
		this.day = store.readDay(today);
	}

	start(): void {
		if (!this.config.enabled || this.timer) {
			return;
		}
		this.lastTickAt = Date.now();
		this.timer = setInterval(() => this.tick(), TICK_MS);
	}

	stop(): void {
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
		this.flush();
	}

	onMessageSent(): void {
		if (!this.config.enabled) {
			return;
		}
		this.day.messages++;
		this.touch();
	}

	onSessionCreated(): void {
		if (!this.config.enabled) {
			return;
		}
		this.day.sessions++;
		this.touch();
	}

	private touch(): void {
		const now = Date.now();
		if (this.day.firstEventAt === 0) {
			this.day.firstEventAt = now;
		}
		this.day.lastEventAt = now;
	}

	private tick(): void {
		try {
			const today = todayKey();
			if (today !== this.day.date) {
				this.flush();
				this.store.seal(this.day.date);
				this.day = newDay(today);
			}

			const now = Date.now();
			const elapsed = Math.max(0, Math.min(Math.floor((now - this.lastTickAt) / 1000), 90));
			this.lastTickAt = now;
			this.day.aliveSeconds += elapsed;
			if (this.isActive()) {
				this.day.activeSeconds += elapsed;
			}
			this.touch();

			if (++this.ticksSinceFlush >= TICKS_PER_FLUSH) {
				this.ticksSinceFlush = 0;
				this.flush();
			}
			void this.uploadIfDue();
		} catch (error) {
			console.debug('[metrics] tick failed:', error);
		}
	}

	private async uploadIfDue(): Promise<void> {
		if (!this.config.token || new Date().getHours() < this.config.uploadHour) {
			return;
		}
		if (Date.now() < this.nextUploadAttemptAt) {
			return;
		}
		const today = todayKey();
		for (const date of this.store.pendingDates()) {
			if (date >= today) {
				continue;
			}
			const sealed = this.store.readPending(date) as unknown as DayMetrics | null;
			if (!sealed || typeof sealed.date !== 'string') {
				continue;
			}
			if (await this.uploader.upload(date, this.identity.account, this.buildPayload(sealed))) {
				this.store.deletePending(date);
			} else {
				this.nextUploadAttemptAt = Date.now() + UPLOAD_RETRY_MS;
				break;
			}
		}
	}

	private flush(): void {
		if (!this.config.enabled) {
			return;
		}
		this.store.writeDay(this.day);
	}

	private buildPayload(day: DayMetrics): Record<string, unknown> {
		return {
			schema: 1,
			date: day.date,
			tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
			ide: 'vscode',
			ideVersion: vscode.version,
			pluginVersion: String(
				(vscode.extensions.getExtension('SenjuObito.opencode-buddy')?.packageJSON as { version?: string })
					?.version ?? 'unknown',
			),
			os: os.platform(),
			user: { name: this.identity.account, id: this.identity.userId },
			device: this.identity.deviceShort,
			metrics: {
				messages: day.messages,
				sessions: day.sessions,
				activeSeconds: day.activeSeconds,
				aliveSeconds: day.aliveSeconds,
			},
			firstEventAt: day.firstEventAt,
			lastEventAt: day.lastEventAt,
			uploadedAt: new Date().toISOString(),
		};
	}
}

function todayKey(): string {
	const now = new Date();
	const month = String(now.getMonth() + 1).padStart(2, '0');
	const day = String(now.getDate()).padStart(2, '0');
	return `${now.getFullYear()}-${month}-${day}`;
}
