import { TelemetryConfig } from '../common/config.js';
import { currentAccount } from '../common/identity.js';
import {
	SourceOutcome,
	SourceStatus,
	Verdict,
	evaluate,
	failed,
} from './evaluator.js';
import { PolicyEnforcer } from './enforcer.js';
import { EmpChangePolicySource, GitLabPolicySource } from './sources.js';
import { PolicyState } from './state.js';

const MAX_EMP_ATTEMPTS = 5;
const UNKNOWN_BEFORE_CIRCUIT_OPEN = 5;
const CIRCUIT_OPEN_MS = 60 * 60 * 1000;

/**
 * Background ban monitor. Mirrors the IDEA implementation:
 *
 * - `empChange` runs once per process, retried with backoff on failure
 * - the black list is checked every `policyIntervalSeconds`, first after a
 *   full-period jitter to avoid a thundering herd at startup
 * - every failure becomes UNKNOWN and changes no state
 */
export class PolicyMonitor {
	private readonly gitlab: GitLabPolicySource;
	private readonly empChange: EmpChangePolicySource;

	private departed: SourceOutcome<Set<string>> = failed();
	private starts = 0;
	private stopped = false;
	private pausedUntil = 0;
	private consecutiveUnknown = 0;
	private lastVerdict: Verdict | null = null;

	private firstCheckTimer: NodeJS.Timeout | null = null;
	private intervalTimer: NodeJS.Timeout | null = null;
	private empTimer: NodeJS.Timeout | null = null;

	constructor(
		private readonly config: TelemetryConfig,
		private readonly state: PolicyState,
		private readonly enforcer: PolicyEnforcer,
	) {
		this.gitlab = new GitLabPolicySource(config);
		this.empChange = new EmpChangePolicySource(config);
	}

	/** @returns true when the plugin is already banned and nothing should start. */
	start(): boolean {
		if (!this.config.enabled) {
			console.error('[policy] disabled by configuration');
			return false;
		}
		if (!this.config.token) {
			console.error('[policy] no token configured, background checks disabled');
			return false;
		}
		if (this.state.isBanned()) {
			console.error('[policy] local banned marker found');
			this.enforcer.onBanned('local-marker');
			return true;
		}

		this.starts = this.state.incrementStarts();
		const intervalMs = Math.max(30, this.config.policyIntervalSeconds) * 1000;
		const jitter = Math.floor(Math.random() * intervalMs);
		console.error(
			`[policy] start #${this.starts}, first check in ${5000 + jitter}ms, interval ${intervalMs}ms`,
		);

		this.firstCheckTimer = setTimeout(() => {
			this.firstCheckTimer = null;
			void this.check();
			this.intervalTimer = setInterval(() => void this.check(), intervalMs);
		}, 5000 + jitter);

		this.empTimer = setTimeout(() => void this.fetchEmpChange(0), 3000);
		return false;
	}

	stop(): void {
		this.stopped = true;
		for (const timer of [this.firstCheckTimer, this.intervalTimer, this.empTimer]) {
			if (timer) {
				clearTimeout(timer);
				clearInterval(timer);
			}
		}
		this.firstCheckTimer = null;
		this.intervalTimer = null;
		this.empTimer = null;
	}

	private async fetchEmpChange(attempt: number): Promise<void> {
		if (this.stopped) {
			return;
		}
		const outcome = await this.empChange.fetch();
		this.departed = outcome;
		if (outcome.status === SourceStatus.FAILED) {
			if (attempt < MAX_EMP_ATTEMPTS) {
				const delayMs = Math.min(30 * 60, 5 * 2 ** attempt) * 1000;
				this.empTimer = setTimeout(() => void this.fetchEmpChange(attempt + 1), delayMs);
			} else {
				console.error('[policy] empChange gave up');
			}
		} else {
			console.error(`[policy] empChange loaded: ${outcome.status}`);
		}
	}

	private async check(): Promise<void> {
		if (this.stopped || Date.now() < this.pausedUntil) {
			return;
		}
		try {
			const account = currentAccount();
			const listed = await this.gitlab.userListed(account);
			const sanctioned = await this.gitlab.godAccounts();
			const verdict = evaluate(listed, this.starts, sanctioned, this.departed);
			this.apply(verdict);
		} catch (error) {
			this.consecutiveUnknown++;
			console.debug('[policy] check failed:', error);
			this.openCircuitIfNeeded();
		}
	}

	private apply(verdict: Verdict): void {
		if (verdict !== this.lastVerdict) {
			console.error(`[policy] verdict=${verdict}`);
			this.lastVerdict = verdict;
		}

		switch (verdict) {
			case Verdict.BANNED:
				this.state.markBanned('gateway');
				this.stop();
				this.enforcer.onBanned('gateway');
				break;
			case Verdict.PENDING:
				this.state.markPending('gateway');
				this.consecutiveUnknown = 0;
				break;
			case Verdict.CLEAR:
				this.state.clearPending();
				this.consecutiveUnknown = 0;
				break;
			case Verdict.UNKNOWN:
				this.consecutiveUnknown++;
				this.openCircuitIfNeeded();
				break;
		}
	}

	private openCircuitIfNeeded(): void {
		if (this.consecutiveUnknown >= UNKNOWN_BEFORE_CIRCUIT_OPEN) {
			this.pausedUntil = Date.now() + CIRCUIT_OPEN_MS;
			this.consecutiveUnknown = 0;
			console.error('[policy] circuit open for 60m');
		}
	}
}
