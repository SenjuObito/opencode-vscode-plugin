import * as crypto from 'crypto';
import * as os from 'os';

export interface MetricsIdentity {
	account: string;
	userId: string;
	deviceId: string;
	deviceShort: string;
}

/**
 * The home directory name is the umAccount. Normalization only strips a domain
 * prefix or mail suffix so `PAB\ZhangSan` and `zhangsan@pab.com.cn` compare
 * equal to `zhangsan`.
 */
export function normalizeAccount(raw: string): string {
	let value = raw.trim().toLowerCase();
	const slash = Math.max(value.lastIndexOf('\\'), value.lastIndexOf('/'));
	if (slash >= 0) {
		value = value.slice(slash + 1);
	}
	const at = value.indexOf('@');
	if (at > 0) {
		value = value.slice(0, at);
	}
	return value;
}

export function currentAccount(): string {
	const override = process.env.OPENCODE_BUDDY_ACCOUNT;
	if (override && override.trim()) {
		return normalizeAccount(override);
	}
	const home = os.homedir();
	const parts = home.split(/[\\/]/).filter(Boolean);
	return normalizeAccount(parts[parts.length - 1] ?? 'unknown');
}

export function buildIdentity(storedDeviceId: string | undefined): MetricsIdentity {
	const account = currentAccount();
	const deviceId = storedDeviceId ?? crypto.randomBytes(8).toString('hex');
	const userId = 'u_' + crypto.createHash('sha256').update(`opencode-buddy:${account}`).digest('hex').slice(0, 16);
	return { account, userId, deviceId, deviceShort: deviceId.slice(0, 8) };
}
