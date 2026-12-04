import { TelemetryConfig } from '../common/config.js';

/**
 * Uploads one sealed day through the GitLab Repository Files API.
 * 201 and `400 already exists` are both success (the path is immutable).
 */
export class MetricsUploader {
	constructor(private readonly config: TelemetryConfig) {}

	async upload(date: string, account: string, payload: Record<string, unknown>): Promise<boolean> {
		if (!this.config.token) {
			return false;
		}
		const filePath = `metrics/${date}/${account}.json`;
		const url =
			`${this.config.gitlabBaseUrl}/api/v4/projects/${this.config.projectId}` +
			`/repository/files/${encodeURIComponent(filePath)}`;
		const body = JSON.stringify({
			branch: this.config.metricsBranch,
			content: JSON.stringify(payload),
			commit_message: `metrics: ${account} ${date}`,
			encoding: 'text',
		});

		try {
			const response = await fetch(url, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'PRIVATE-TOKEN': this.config.token,
				},
				body,
				signal: AbortSignal.timeout(8000),
			});
			if (response.ok) {
				return true;
			}
			if (response.status === 400) {
				const text = await response.text().catch(() => '');
				if (text.includes('already exists')) {
					return true;
				}
			}
			console.debug(`[metrics] upload failed: HTTP ${response.status}`);
			return false;
		} catch {
			return false;
		}
	}
}
