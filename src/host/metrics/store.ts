import * as fs from 'fs';
import * as path from 'path';

export interface DayMetrics {
	date: string;
	messages: number;
	sessions: number;
	activeSeconds: number;
	aliveSeconds: number;
	firstEventAt: number;
	lastEventAt: number;
}

export function newDay(date: string): DayMetrics {
	return {
		date,
		messages: 0,
		sessions: 0,
		activeSeconds: 0,
		aliveSeconds: 0,
		firstEventAt: 0,
		lastEventAt: 0,
	};
}

export function touch(day: DayMetrics): void {
	const now = Date.now();
	if (day.firstEventAt === 0) {
		day.firstEventAt = now;
	}
	day.lastEventAt = now;
}

export class MetricsStore {
	constructor(private readonly root: string) {}

	identityFile(): string {
		return path.join(this.root, 'identity.json');
	}

	dayFile(date: string): string {
		return path.join(this.root, 'day', `${date}.json`);
	}

	pendingFile(date: string): string {
		return path.join(this.root, 'pending', `${date}.json`);
	}

	readDay(date: string): DayMetrics {
		try {
			const parsed = JSON.parse(fs.readFileSync(this.dayFile(date), 'utf8')) as Partial<DayMetrics>;
			return { ...newDay(date), ...parsed, date };
		} catch {
			return newDay(date);
		}
	}

	writeDay(day: DayMetrics): void {
		this.writeAtomic(this.dayFile(day.date), JSON.stringify(day));
	}

	seal(date: string): void {
		const from = this.dayFile(date);
		if (!fs.existsSync(from)) {
			return;
		}
		try {
			fs.mkdirSync(path.join(this.root, 'pending'), { recursive: true });
			fs.renameSync(from, this.pendingFile(date));
		} catch {
			// best effort
		}
	}

	/** Seals every day file that is not today (crash recovery). */
	recover(today: string): void {
		const dir = path.join(this.root, 'day');
		if (!fs.existsSync(dir)) {
			return;
		}
		for (const name of fs.readdirSync(dir)) {
			if (!name.endsWith('.json')) {
				continue;
			}
			const date = name.slice(0, -'.json'.length);
			if (date !== today) {
				this.seal(date);
			}
		}
	}

	pendingDates(): string[] {
		const dir = path.join(this.root, 'pending');
		if (!fs.existsSync(dir)) {
			return [];
		}
		return fs
			.readdirSync(dir)
			.filter((name) => name.endsWith('.json'))
			.map((name) => name.slice(0, -'.json'.length))
			.sort();
	}

	readPending(date: string): Record<string, unknown> | null {
		try {
			return JSON.parse(fs.readFileSync(this.pendingFile(date), 'utf8')) as Record<string, unknown>;
		} catch {
			return null;
		}
	}

	deletePending(date: string): void {
		try {
			fs.rmSync(this.pendingFile(date), { force: true });
		} catch {
			// best effort
		}
	}

	private writeAtomic(file: string, content: string): void {
		try {
			fs.mkdirSync(path.dirname(file), { recursive: true });
			const tmp = `${file}.tmp`;
			fs.writeFileSync(tmp, content, 'utf8');
			fs.renameSync(tmp, file);
		} catch {
			// best effort
		}
	}
}
