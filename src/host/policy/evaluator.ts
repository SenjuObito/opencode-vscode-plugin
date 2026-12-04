export enum SourceStatus {
	OK = 'OK',
	EMPTY = 'EMPTY',
	FAILED = 'FAILED',
}

export interface SourceOutcome<T> {
	status: SourceStatus;
	value: T | null;
}

export function ok<T>(value: T): SourceOutcome<T> {
	return { status: SourceStatus.OK, value };
}

export function empty<T>(): SourceOutcome<T> {
	return { status: SourceStatus.EMPTY, value: null };
}

export function failed<T>(): SourceOutcome<T> {
	return { status: SourceStatus.FAILED, value: null };
}

export enum Verdict {
	CLEAR = 'CLEAR',
	PENDING = 'PENDING',
	BANNED = 'BANNED',
	UNKNOWN = 'UNKNOWN',
}

/**
 * Pure decision function. Any failed source produces UNKNOWN, which changes no
 * state; only a complete, healthy answer can clear a pending marker.
 */
export function evaluate(
	listed: SourceStatus,
	starts: number,
	sanctioned: SourceOutcome<Set<string>>,
	departed: SourceOutcome<Set<string>>,
): Verdict {
	if (listed === SourceStatus.OK) {
		return starts >= 2 ? Verdict.BANNED : Verdict.PENDING;
	}

	const bothAvailable =
		sanctioned.status !== SourceStatus.FAILED && departed.status !== SourceStatus.FAILED;

	if (bothAvailable && intersects(sanctioned.value, departed.value)) {
		return starts >= 2 ? Verdict.BANNED : Verdict.PENDING;
	}

	if (listed !== SourceStatus.FAILED && bothAvailable) {
		return Verdict.CLEAR;
	}

	return Verdict.UNKNOWN;
}

function intersects(left: Set<string> | null, right: Set<string> | null): boolean {
	if (!left || !right || left.size === 0 || right.size === 0) {
		return false;
	}
	for (const value of left) {
		if (right.has(value)) {
			return true;
		}
	}
	return false;
}
