/**
 * SponsorsHandler — 宿主侧在线拉取 SPONSORS.md 并推送给 Webview。
 *
 * 复用统一传输层 `httpClient`（代理 + 硬超时 + 结构化日志）。
 * 失败时不伪造数据，透传 `{ ok: false }` 由前端静默回退本地构建内置的 `SPONSORS_DATA`。
 */
import { BaseMessageHandler } from '../router/MessageHandler';
import { HandlerContext } from '../router/HandlerContext';
import { PluginFileLogger } from '../util/PluginFileLogger';
import { httpRequest } from '../net/httpClient';

const SUPPORTED_TYPES = ['get_sponsors'];
const GITHUB_SPONSORS_RAW_URL = 'https://raw.githubusercontent.com/SenjuObito/opencode-vscode-plugin/main/SPONSORS.md';
const REQUEST_TIMEOUT_MS = 6_000;

export interface ParsedSponsor {
	id: string;
	order: number;
	name: string;
	amount: number;
	amountLabel: string;
	date: string | null;
}

function parseSponsorDate(raw: string): string | null {
	const value = raw.trim();
	if (!value || value === '-' || value === '—') {
		return null;
	}
	const zhMatch = value.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
	if (zhMatch) {
		return `${zhMatch[1]}-${zhMatch[2].padStart(2, '0')}-${zhMatch[3].padStart(2, '0')}`;
	}
	const isoMatch = value.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
	if (isoMatch) {
		return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
	}
	return null;
}

function parseSponsorAmount(raw: string): { amount: number; amountLabel: string } {
	const label = raw.trim();
	const numericMatch = label.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
	const amount = numericMatch ? Number.parseFloat(numericMatch[1]) : 0;
	return {
		amount: Number.isFinite(amount) ? amount : 0,
		amountLabel: label,
	};
}

export function parseSponsorsMarkdown(raw: string): ParsedSponsor[] {
	const entries: ParsedSponsor[] = [];
	const lines = raw.split(/\r?\n/);

	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) {
			continue;
		}
		const cells = trimmed
			.slice(1, -1)
			.split('|')
			.map((cell) => cell.trim());

		if (cells.length < 3) {
			continue;
		}
		const [name, amountCell, dateCell] = cells;
		if (!name || name === '名称' || /^name$/i.test(name)) {
			continue;
		}
		if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) {
			continue;
		}

		const { amount, amountLabel } = parseSponsorAmount(amountCell);
		const date = parseSponsorDate(dateCell);
		const order = entries.length + 1;

		entries.push({
			id: `sponsor-${order}-${date ?? 'legacy'}`,
			order,
			name,
			amount,
			amountLabel,
			date,
		});
	}

	return entries;
}

export class SponsorsHandler extends BaseMessageHandler {
	private inFlight = false;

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

	prefetch(): void {
		if (!this.inFlight) {
			void this.fetchSponsors();
		}
	}

	private async fetchSponsors(): Promise<void> {
		this.inFlight = true;
		try {
			const resp = await httpRequest(GITHUB_SPONSORS_RAW_URL, {
				headers: { Accept: 'text/plain; charset=utf-8' },
				timeoutMs: REQUEST_TIMEOUT_MS,
			});
			if (!resp.ok) {
				throw new Error(`SPONSORS.md HTTP ${resp.status}`);
			}
			const sponsors = parseSponsorsMarkdown(resp.text);
			if (sponsors.length === 0) {
				throw new Error('Parsed 0 sponsor entries from SPONSORS.md');
			}
			PluginFileLogger.info('SponsorsHandler', `Fetched ${sponsors.length} sponsors from GitHub`);
			this.callJavaScript(
				'onSponsorsReceived',
				JSON.stringify({ ok: true, sponsors }),
			);
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			PluginFileLogger.warn('SponsorsHandler', `Failed to fetch online SPONSORS.md: ${msg}`);
			this.callJavaScript(
				'onSponsorsReceived',
				JSON.stringify({ ok: false, error: msg }),
			);
		} finally {
			this.inFlight = false;
		}
	}
}
