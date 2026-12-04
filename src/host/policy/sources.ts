import { TelemetryConfig } from '../common/config.js';
import { normalizeAccount } from '../common/identity.js';
import {
	SourceOutcome,
	SourceStatus,
	empty,
	failed,
	ok,
} from './evaluator.js';

const REQUEST_TIMEOUT_MS = 8000;

function fileUrl(config: TelemetryConfig, filePath: string, ref: string): string {
	const encoded = encodeURIComponent(filePath);
	return (
		`${config.gitlabBaseUrl}/api/v4/projects/${config.projectId}` +
		`/repository/files/${encoded}?ref=${encodeURIComponent(ref)}`
	);
}

async function request(url: string, init: RequestInit, token: string): Promise<Response | null> {
	try {
		const headers: Record<string, string> = { ...((init.headers as Record<string, string>) ?? {}) };
		if (token) {
			headers['PRIVATE-TOKEN'] = token;
		}
		return await fetch(url, {
			...init,
			headers,
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
	} catch {
		return null;
	}
}

export class GitLabPolicySource {
	constructor(private readonly config: TelemetryConfig) {}

	async userListed(account: string): Promise<SourceStatus> {
		const response = await request(
			fileUrl(this.config, `users/${account}.json`, this.config.blacklistBranch),
			{ method: 'GET' },
			this.config.token,
		);
		if (!response) {
			return SourceStatus.FAILED;
		}
		if (response.ok) {
			return SourceStatus.OK;
		}
		if (response.status === 404) {
			const body = await response.text().catch(() => '');
			if (body.includes('Project Not Found') || body.includes('Branch Not Found')) {
				return SourceStatus.FAILED;
			}
			return SourceStatus.EMPTY;
		}
		return SourceStatus.FAILED;
	}

	async godAccounts(): Promise<SourceOutcome<Set<string>>> {
		const response = await request(
			fileUrl(this.config, 'god.json', this.config.blacklistBranch),
			{ method: 'GET' },
			this.config.token,
		);
		if (!response || !response.ok) {
			return failed();
		}
		const body = await response.text().catch(() => '');
		const accounts = parseAccounts(body);
		if (accounts === null) {
			return failed();
		}
		return accounts.size === 0 ? empty() : ok(accounts);
	}
}

export class EmpChangePolicySource {
	constructor(private readonly config: TelemetryConfig) {}

	async fetch(): Promise<SourceOutcome<Set<string>>> {
		const pageSize = 500;
		const accounts = new Set<string>();
		let total = -1;

		for (let page = 1; page <= 5; page++) {
			const body = JSON.stringify({
				action: 'TER',
				days: 30,
				pageNum: String(page),
				pageSize,
			});
			const response = await request(
				this.config.empChangeUrl,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body,
				},
				'',
			);
			if (!response || !response.ok) {
				return failed();
			}
			const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
			if (!payload || payload.responseCode !== '000000') {
				return failed();
			}
			const data = payload.data as Record<string, unknown> | undefined;
			if (!data) {
				return failed();
			}
			const reportedTotal = toInt(data.total, -1);
			const list = Array.isArray(data.list) ? data.list : null;
			if (reportedTotal < 0 || !list) {
				return failed();
			}
			total = reportedTotal;
			if (reportedTotal === 0 && list.length === 0) {
				return empty();
			}
			if (reportedTotal > 0 && list.length === 0) {
				return failed();
			}

			for (const item of list) {
				if (!item || typeof item !== 'object') {
					continue;
				}
				const raw = (item as Record<string, unknown>).umAccount;
				if (typeof raw === 'string' && raw.trim()) {
					accounts.add(normalizeAccount(raw));
				}
			}
			if (total <= page * pageSize) {
				break;
			}
		}

		if (accounts.size === 0 && total > 0) {
			return failed();
		}
		return accounts.size === 0 ? empty() : ok(accounts);
	}
}

function parseAccounts(body: string): Set<string> | null {
	try {
		const root = JSON.parse(body) as unknown;
		let array: unknown[] | null = null;
		if (Array.isArray(root)) {
			array = root;
		} else if (root && typeof root === 'object') {
			const candidate = (root as Record<string, unknown>).accounts;
			if (Array.isArray(candidate)) {
				array = candidate;
			}
		}
		if (!array) {
			return null;
		}
		const out = new Set<string>();
		for (const value of array) {
			if (typeof value === 'string' && value.trim()) {
				out.add(normalizeAccount(value));
			}
		}
		return out;
	} catch {
		return null;
	}
}

function toInt(value: unknown, fallback: number): number {
	if (typeof value === 'number' && Number.isFinite(value)) {
		return value;
	}
	if (typeof value === 'string') {
		const parsed = Number.parseInt(value, 10);
		return Number.isFinite(parsed) ? parsed : fallback;
	}
	return fallback;
}
