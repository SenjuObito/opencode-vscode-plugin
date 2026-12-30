/**
 * ProjectStatsHandler — 宿主侧统一拉取本插件市场下载量与 GitHub Star 数。
 *
 * 严格遵循数据来源准则：并发请求官方公开 API（VS Code Marketplace + GitHub），
 * 成功多少返回多少；失败或缺失的字段保持 undefined，绝不伪造兜底数字。
 */
import { BaseMessageHandler } from '../router/MessageHandler';
import { HandlerContext } from '../router/HandlerContext';
import { PluginFileLogger } from '../util/PluginFileLogger';
import { isGithubApiRateLimited, recordGithubApiRateLimit } from '../util/githubRateLimit';
import type { ProjectStatsCache } from '../settings/SettingsService';

const SUPPORTED_TYPES = ['get_project_stats'];
const EXTENSION_ID = 'SenjuObito.opencode-buddy';
const VSCODE_MARKETPLACE_API = 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';
const GITHUB_REPO_API = 'https://api.github.com/repos/SenjuObito/opencode-vscode-plugin';
const REQUEST_TIMEOUT_MS = 6_000;
const CACHE_TTL_MS = 10 * 60 * 1000;

interface ProjectStatsPayload {
	downloads?: number;
	installs?: number;
	stars?: number;
	fetchedAt: number;
}

export class ProjectStatsHandler extends BaseMessageHandler {
	private inFlight = false;
	private cache: ProjectStatsCache | null = null;

	constructor(context: HandlerContext) {
		super(context);
	}

	getSupportedTypes(): string[] {
		return SUPPORTED_TYPES;
	}

	handle(type: string, _content: string): boolean {
		if (!this.matchesType(type, ...SUPPORTED_TYPES)) {
			return false;
		}
		this.prefetch();
		return true;
	}

	/**
	 * SWR 预取：若有持久化缓存则立即 0ms 回推给前端；超过 TTL 或缺关键字段时
	 * 在后台静默刷新并再次推送。
	 */
	prefetch(): void {
		const stored = this.cache ?? this.context.getSettingsService().getProjectStatsCache();
		if (stored) {
			this.cache = stored;
			this.callJavaScript('onProjectStatsReceived', JSON.stringify(stored));
		}
		const isFresh = stored !== null
			&& stored.downloads !== undefined
			&& stored.stars !== undefined
			&& Date.now() - stored.fetchedAt < CACHE_TTL_MS;
		if (!isFresh && !this.inFlight) {
			void this.fetchStats();
		}
	}

	private async fetchStats(): Promise<void> {
		this.inFlight = true;
		try {
			const [marketplace, stars] = await Promise.all([
				this.fetchMarketplaceStats(),
				this.fetchGithubStars(),
			]);
			const payload: ProjectStatsCache = {
				...(marketplace.downloads !== undefined ? { downloads: marketplace.downloads } : {}),
				...(marketplace.installs !== undefined ? { installs: marketplace.installs } : {}),
				...(stars !== undefined ? { stars } : {}),
				fetchedAt: Date.now(),
			};
			if (payload.downloads !== undefined || payload.stars !== undefined) {
				this.cache = payload;
				this.context.getSettingsService().setProjectStatsCache(payload);
			}
			PluginFileLogger.info(
				'ProjectStatsHandler',
				`Stats fetched: downloads=${payload.downloads ?? 'n/a'} installs=${payload.installs ?? 'n/a'} stars=${payload.stars ?? 'n/a'}`,
			);
			this.callJavaScript('onProjectStatsReceived', JSON.stringify(payload));
		} finally {
			this.inFlight = false;
		}
	}

	private async fetchMarketplaceStats(): Promise<{ downloads?: number; installs?: number }> {
		try {
			const resp = await fetch(VSCODE_MARKETPLACE_API, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'application/json;api-version=3.0-preview.1',
				},
				body: JSON.stringify({
					filters: [{ criteria: [{ filterType: 7, value: EXTENSION_ID }] }],
					flags: 914,
				}),
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			if (!resp.ok) {
				throw new Error(`Marketplace API ${resp.status}`);
			}
			const data = (await resp.json()) as {
				results?: Array<{
					extensions?: Array<{
						statistics?: Array<{ statisticName?: string; value?: number }>;
					}>;
				}>;
			};
			const stats = data.results?.[0]?.extensions?.[0]?.statistics ?? [];
			const readStat = (name: string): number | undefined => {
				const item = stats.find((s) => s.statisticName === name);
				return typeof item?.value === 'number' && Number.isFinite(item.value) ? item.value : undefined;
			};
			const installs = readStat('install');
			const updates = readStat('updateCount');
			const downloads = installs !== undefined
				? installs + (updates ?? 0)
				: undefined;
			return { downloads, installs };
		} catch (err) {
			PluginFileLogger.warn(
				'ProjectStatsHandler',
				`Failed to fetch VS Code Marketplace stats: ${err instanceof Error ? err.message : String(err)}`,
			);
			return {};
		}
	}

	private async fetchGithubStars(): Promise<number | undefined> {
		const fetchFromApi = async (): Promise<number> => {
			if (isGithubApiRateLimited()) {
				throw new Error('GitHub API rate-limited');
			}
			const resp = await fetch(GITHUB_REPO_API, {
				headers: {
					Accept: 'application/vnd.github+json',
					'User-Agent': 'opencode-vscode-plugin',
				},
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			if (!resp.ok) {
				if (resp.status === 403) {
					recordGithubApiRateLimit(resp.headers);
				}
				throw new Error(`GitHub API ${resp.status}`);
			}
			const data = (await resp.json()) as { stargazers_count?: unknown };
			if (typeof data.stargazers_count === 'number' && Number.isFinite(data.stargazers_count)) {
				return data.stargazers_count;
			}
			throw new Error('Missing stargazers_count');
		};

		const fetchFromShields = async (): Promise<number> => {
			const resp = await fetch(
				'https://img.shields.io/github/stars/SenjuObito/opencode-vscode-plugin.json',
				{
					headers: { Accept: 'application/json', 'User-Agent': 'opencode-vscode-plugin' },
					signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
				},
			);
			if (!resp.ok) {
				throw new Error(`shields.io ${resp.status}`);
			}
			const data = (await resp.json()) as { value?: unknown; message?: unknown };
			const raw = typeof data.value === 'string'
				? data.value.trim()
				: (typeof data.message === 'string' ? data.message.trim() : '');
			const parsed = parseCompactCount(raw);
			if (parsed !== undefined) {
				return parsed;
			}
			throw new Error('Invalid shields.io count');
		};

		try {
			return await Promise.any([fetchFromApi(), fetchFromShields()]);
		} catch (err) {
			PluginFileLogger.warn(
				'ProjectStatsHandler',
				`Failed to fetch GitHub stars from all sources: ${err instanceof Error ? err.message : String(err)}`,
			);
			return undefined;
		}
	}
}

function parseCompactCount(raw: string): number | undefined {
	if (!raw) {
		return undefined;
	}
	const match = /^([0-9]+(?:\.[0-9]+)?)([kKmM])?$/.exec(raw.replace(/,/g, ''));
	if (!match) {
		return undefined;
	}
	const num = Number(match[1]);
	if (!Number.isFinite(num)) {
		return undefined;
	}
	const suffix = match[2]?.toLowerCase();
	if (suffix === 'k') {
		return Math.round(num * 1_000);
	}
	if (suffix === 'm') {
		return Math.round(num * 1_000_000);
	}
	return Math.round(num);
}
