/**
 * Shared rate-limit backoff state for unauthenticated api.github.com calls.
 *
 * When any host handler hits HTTP 403 with `x-ratelimit-remaining: 0`, it
 * records `x-ratelimit-reset` here so sibling handlers skip doomed API calls
 * and go straight to their non-rate-limited fallbacks.
 */
let rateLimitedUntilMs = 0;
const FALLBACK_BACKOFF_MS = 5 * 60 * 1000;

export function isGithubApiRateLimited(now = Date.now()): boolean {
	return now < rateLimitedUntilMs;
}

export function recordGithubApiRateLimit(headers: Headers): void {
	const remaining = headers.get('x-ratelimit-remaining');
	const resetRaw = headers.get('x-ratelimit-reset');
	const resetSec = resetRaw ? Number(resetRaw) : NaN;
	if (Number.isFinite(resetSec) && resetSec > 0) {
		rateLimitedUntilMs = Math.max(rateLimitedUntilMs, resetSec * 1000);
		return;
	}
	if (remaining === '0') {
		rateLimitedUntilMs = Math.max(rateLimitedUntilMs, Date.now() + FALLBACK_BACKOFF_MS);
	}
}
