/**
 * ReleasesHandler — 宿主侧唯一 GitHub Releases 网络边界。
 *
 * Webview 处于沙箱内，直连 `api.github.com` 容易受 CSP / 代理限制；由宿主
 * Node.js 发起请求可复用 IDE 代理环境，并把真实错误与结果透传给前端，
 * 不在宿主侧伪造或回落旧的本地数据。
 */
import { BaseMessageHandler } from '../router/MessageHandler';
import { HandlerContext } from '../router/HandlerContext';
import { PluginFileLogger } from '../util/PluginFileLogger';
import { isGithubApiRateLimited, recordGithubApiRateLimit } from '../util/githubRateLimit';

const SUPPORTED_TYPES = ['get_github_releases'];
const GITHUB_RELEASES_API = 'https://api.github.com/repos/SenjuObito/opencode-vscode-plugin/releases?per_page=30';
const GITHUB_RELEASES_ATOM = 'https://github.com/SenjuObito/opencode-vscode-plugin/releases.atom';
const REQUEST_TIMEOUT_MS = 10_000;

function decodeXmlEntities(text: string): string {
	return text
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&amp;/g, '&');
}

function htmlToPlainText(html: string): string {
	return decodeXmlEntities(
		html
			.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n### $1\n')
			.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n')
			.replace(/<br\s*\/?>/gi, '\n')
			.replace(/<\/p>/gi, '\n\n')
			.replace(/<[^>]+>/g, ''),
	)
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

function parseReleasesAtom(xml: string): Array<{ tag_name: string; published_at: string; body: string }> {
	const entries: Array<{ tag_name: string; published_at: string; body: string }> = [];
	const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
	let match: RegExpExecArray | null;
	while ((match = entryRegex.exec(xml)) !== null) {
		const block = match[1];
		const idMatch = /<id>[^<]*\/([^/<]+)<\/id>/i.exec(block);
		const updatedMatch = /<updated>([^<]+)<\/updated>/i.exec(block);
		const contentMatch = /<content[^>]*>([\s\S]*?)<\/content>/i.exec(block);
		const tag = idMatch ? decodeXmlEntities(idMatch[1].trim()) : '';
		if (!tag) {
			continue;
		}
		const bodyHtml = contentMatch ? decodeXmlEntities(contentMatch[1]) : '';
		entries.push({
			tag_name: tag,
			published_at: updatedMatch ? updatedMatch[1].trim() : '',
			body: htmlToPlainText(bodyHtml),
		});
	}
	return entries;
}

export class ReleasesHandler extends BaseMessageHandler {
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
			void this.fetchReleases();
		}
	}

	private async fetchReleases(): Promise<void> {
		this.inFlight = true;
		let apiError = '';
		try {
			if (!isGithubApiRateLimited()) {
				try {
					const resp = await fetch(GITHUB_RELEASES_API, {
						headers: {
							Accept: 'application/vnd.github+json',
							'User-Agent': 'opencode-vscode-plugin',
						},
						signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
					});
					if (resp.ok) {
						const data = (await resp.json()) as unknown;
						const releases = Array.isArray(data) ? data : [];
						PluginFileLogger.info('ReleasesHandler', `Fetched ${releases.length} GitHub releases via API`);
						this.callJavaScript(
							'onGithubReleasesReceived',
							JSON.stringify({ ok: true, releases }),
						);
						return;
					}
					if (resp.status === 403) {
						recordGithubApiRateLimit(resp.headers);
					}
					apiError = `GitHub API ${resp.status}`;
					PluginFileLogger.warn('ReleasesHandler', `${apiError}, falling back to releases.atom`);
				} catch (err) {
					apiError = err instanceof Error ? err.message : String(err);
					PluginFileLogger.warn('ReleasesHandler', `Failed to fetch GitHub releases via API: ${apiError}`);
				}
			}

			// API 被限流（403）或异常时，降级到公开的 releases.atom feed。
			try {
				const atomResp = await fetch(GITHUB_RELEASES_ATOM, {
					headers: { 'User-Agent': 'opencode-vscode-plugin' },
					signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
				});
				if (!atomResp.ok) {
					throw new Error(`releases.atom ${atomResp.status}`);
				}
				const xml = await atomResp.text();
				const releases = parseReleasesAtom(xml);
				if (releases.length > 0) {
					PluginFileLogger.info('ReleasesHandler', `Fetched ${releases.length} GitHub releases via atom feed`);
					this.callJavaScript(
						'onGithubReleasesReceived',
						JSON.stringify({ ok: true, releases }),
					);
					return;
				}
				throw new Error('Empty releases.atom feed');
			} catch (err) {
				const fallbackError = err instanceof Error ? err.message : String(err);
				PluginFileLogger.warn('ReleasesHandler', `Failed to fetch releases.atom: ${fallbackError}`);
				this.callJavaScript(
					'onGithubReleasesReceived',
					JSON.stringify({ ok: false, error: apiError || fallbackError }),
				);
			}
		} finally {
			this.inFlight = false;
		}
	}
}
