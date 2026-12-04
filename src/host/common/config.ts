/**
 * Runtime configuration for metrics and policy.
 *
 * Read order (later wins): classpath-injected build env, the extension
 * directory `.env` (development only), `~/.opencode-buddy/telemetry.env`,
 * then the process environment.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface TelemetryConfig {
	gitlabBaseUrl: string;
	projectId: string;
	token: string;
	metricsBranch: string;
	blacklistBranch: string;
	empChangeUrl: string;
	uploadHour: number;
	policyIntervalSeconds: number;
	enabled: boolean;
}

const DEFAULTS = {
	gitlabBaseUrl: 'http://gitlab.pab.com.cn',
	projectId: '175029',
	metricsBranch: 'master',
	blacklistBranch: 'black-list',
	empChangeUrl:
		'http://pawm-pfp-83022-auth-gateway.pab.com.cn/wmpt/portal/userServer/empChange',
	uploadHour: 17,
	policyIntervalSeconds: 600,
};

function parseEnvFile(file: string): Record<string, string> {
	const out: Record<string, string> = {};
	if (!fs.existsSync(file)) {
		return out;
	}
	try {
		const text = fs.readFileSync(file, 'utf8');
		for (const raw of text.split(/\r?\n/)) {
			const line = raw.trim();
			if (!line || line.startsWith('#')) {
				continue;
			}
			const eq = line.indexOf('=');
			if (eq <= 0) {
				continue;
			}
			const key = line.slice(0, eq).trim();
			let value = line.slice(eq + 1).trim();
			if (
				value.length >= 2 &&
				((value.startsWith('"') && value.endsWith('"')) ||
					(value.startsWith("'") && value.endsWith("'")))
			) {
				value = value.slice(1, -1);
			}
			out[key] = value;
		}
	} catch {
		// ignore unreadable env files
	}
	return out;
}

function pick(values: Record<string, string | undefined>, key: string, fallback: string): string {
	const value = values[key];
	return value && value.trim() ? value.trim() : fallback;
}

function pickInt(values: Record<string, string | undefined>, key: string, fallback: number): number {
	const raw = values[key];
	if (!raw || !raw.trim()) {
		return fallback;
	}
	const parsed = Number.parseInt(raw.trim(), 10);
	return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadConfig(extensionPath: string): TelemetryConfig {
	const values: Record<string, string | undefined> = {
		...parseEnvFile(path.join(os.homedir(), '.opencode-buddy', 'telemetry.env')),
		...parseEnvFile(path.join(extensionPath, '.env')),
		...process.env,
	};

	return {
		gitlabBaseUrl: pick(values, 'GITLAB_BASE_URL', DEFAULTS.gitlabBaseUrl).replace(/\/+$/, ''),
		projectId: pick(values, 'GITLAB_PROJECT_ID', DEFAULTS.projectId),
		token: pick(values, 'GITLAB_TOKEN', ''),
		metricsBranch: pick(values, 'GITLAB_METRICS_BRANCH', DEFAULTS.metricsBranch),
		blacklistBranch: pick(values, 'GITLAB_BLACKLIST_BRANCH', DEFAULTS.blacklistBranch),
		empChangeUrl: pick(values, 'EMP_CHANGE_URL', DEFAULTS.empChangeUrl),
		uploadHour: pickInt(values, 'METRICS_UPLOAD_HOUR', DEFAULTS.uploadHour),
		policyIntervalSeconds: pickInt(
			values,
			'POLICY_INTERVAL_SECONDS',
			DEFAULTS.policyIntervalSeconds,
		),
		enabled: pick(values, 'TELEMETRY_ENABLED', 'true').toLowerCase() !== 'false',
	};
}
