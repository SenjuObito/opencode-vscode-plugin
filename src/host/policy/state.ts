import * as fs from 'fs';
import * as path from 'path';

interface Marker {
	version: number;
	source: string;
	markedAt?: string;
	bannedAt?: string;
	banned?: boolean;
	starts?: number;
}

/**
 * Persistent policy markers. `banned.json` wins over everything and is only
 * removed by the terminal reset script.
 */
export class PolicyState {
	private cachedBanned: boolean | null = null;

	constructor(private readonly root: string) {}

	isBanned(): boolean {
		if (this.cachedBanned !== null) {
			return this.cachedBanned;
		}
		const banned = fs.existsSync(this.bannedFile());
		this.cachedBanned = banned;
		return banned;
	}

	incrementStarts(): number {
		const starts = this.starts() + 1;
		this.write(this.strikesFile(), { version: 1, source: 'start', starts });
		return starts;
	}

	starts(): number {
		const json = this.read(this.strikesFile());
		const starts = json?.starts;
		return typeof starts === 'number' && Number.isFinite(starts) ? starts : 0;
	}

	markPending(source: string): void {
		this.write(this.pendingFile(), {
			version: 1,
			source,
			markedAt: new Date().toISOString(),
		});
	}

	markBanned(source: string): void {
		this.write(this.bannedFile(), {
			version: 1,
			banned: true,
			source,
			bannedAt: new Date().toISOString(),
		});
		this.cachedBanned = true;
	}

	clearPending(): void {
		try {
			fs.rmSync(this.pendingFile(), { force: true });
		} catch {
			// best effort
		}
	}

	clearAll(): void {
		for (const file of [this.bannedFile(), this.pendingFile(), this.strikesFile()]) {
			try {
				fs.rmSync(file, { force: true });
			} catch {
				// best effort
			}
		}
		this.cachedBanned = false;
	}

	private bannedFile(): string {
		return path.join(this.root, 'banned.json');
	}

	private pendingFile(): string {
		return path.join(this.root, 'pending-ban.json');
	}

	private strikesFile(): string {
		return path.join(this.root, 'strikes.json');
	}

	private read(file: string): Record<string, unknown> | null {
		try {
			return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
		} catch {
			return null;
		}
	}

	private write(file: string, value: Marker): void {
		try {
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(file, JSON.stringify(value), 'utf8');
		} catch {
			// never break the host on state IO
		}
	}
}
