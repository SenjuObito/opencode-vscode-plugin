/**
 * httpClient — 宿主侧唯一出站 HTTP(S) 传输层。
 *
 * 解决 Electron 宿主内全局 `fetch()`（undici）在 Windows 下可能挂死、
 * `AbortSignal.timeout()` 失效以及不读取 VS Code / 环境变量代理的问题。
 * 特性：
 * - 自动读取 VS Code `http.proxy` / 环境变量代理（HTTP CONNECT 隧道）
 * - Socket 级硬超时 + 主动 destroy()，绝不卡死 `inFlight`
 * - IPv4 优先（family: 4），规避 Windows IPv6 happy-eyeballs 挂死
 * - 支持重定向跟随（上限 5 次）与结构化耗时日志
 */
import * as http from 'http';
import * as https from 'https';
import * as tls from 'tls';
import { PluginFileLogger } from '../util/PluginFileLogger';
import { readVscodeProxyInput, resolveProxyForUrl, type ResolvedProxy } from './proxyConfig';

const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 5;
const DEFAULT_USER_AGENT = 'opencode-vscode-plugin';

export interface HttpRequestOptions {
	method?: 'GET' | 'POST';
	headers?: Record<string, string>;
	body?: string;
	timeoutMs?: number;
	maxRedirects?: number;
}

export interface HttpResponse {
	status: number;
	ok: boolean;
	headers: Record<string, string | string[] | undefined>;
	text: string;
	json<T = unknown>(): T;
}

function getHeader(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
	const value = headers[name.toLowerCase()];
	if (Array.isArray(value)) {
		return value[0];
	}
	return value;
}

function buildProxyAuthHeader(proxyUrl: URL): string | undefined {
	if (!proxyUrl.username && !proxyUrl.password) {
		return undefined;
	}
	const credentials = `${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`;
	return `Basic ${Buffer.from(credentials, 'utf8').toString('base64')}`;
}

function createProxyTunnelSocket(
	targetUrl: URL,
	proxy: ResolvedProxy,
	timeoutMs: number,
): Promise<tls.TLSSocket> {
	const proxyUrl = proxy.url!;
	const targetPort = Number(targetUrl.port) || 443;
	const proxyPort = Number(proxyUrl.port) || (proxyUrl.protocol === 'https:' ? 443 : 80);
	const connectModule = proxyUrl.protocol === 'https:' ? https : http;
	const authHeader = buildProxyAuthHeader(proxyUrl);

	return new Promise((resolve, reject) => {
		let settled = false;
		const finishErr = (err: Error) => {
			if (settled) return;
			settled = true;
			reject(err);
		};

		const connectReq = connectModule.request({
			hostname: proxyUrl.hostname,
			port: proxyPort,
			method: 'CONNECT',
			path: `${targetUrl.hostname}:${targetPort}`,
			family: 4,
			rejectUnauthorized: proxy.strictSSL,
			headers: {
				Host: `${targetUrl.hostname}:${targetPort}`,
				...(authHeader ? { 'Proxy-Authorization': authHeader } : {}),
			},
		});

		const timer = setTimeout(() => {
			connectReq.destroy(new Error(`Proxy tunnel timeout after ${timeoutMs}ms`));
		}, timeoutMs);

		connectReq.on('connect', (res, socket) => {
			clearTimeout(timer);
			if (res.statusCode !== 200) {
				socket.destroy();
				finishErr(new Error(`Proxy CONNECT failed with status ${res.statusCode}`));
				return;
			}
			const tlsSocket = tls.connect({
				socket,
				servername: targetUrl.hostname,
				rejectUnauthorized: proxy.strictSSL,
			});
			tlsSocket.once('error', (err) => finishErr(err));
			if (!settled) {
				settled = true;
				resolve(tlsSocket);
			}
		});

		connectReq.on('error', (err) => {
			clearTimeout(timer);
			finishErr(err);
		});

		connectReq.end();
	});
}

async function performSingleRequest(
	targetUrl: URL,
	options: HttpRequestOptions,
	proxy: ResolvedProxy,
): Promise<HttpResponse> {
	const method = options.method ?? 'GET';
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const isHttps = targetUrl.protocol === 'https:';
	const headers: Record<string, string> = {
		'User-Agent': DEFAULT_USER_AGENT,
		...options.headers,
	};
	if (options.body !== undefined && !headers['Content-Length'] && !headers['content-length']) {
		headers['Content-Length'] = String(Buffer.byteLength(options.body, 'utf8'));
	}

	let tunnelSocket: tls.TLSSocket | undefined;
	if (isHttps && proxy.url) {
		tunnelSocket = await createProxyTunnelSocket(targetUrl, proxy, timeoutMs);
	}

	const useHttpProxyDirectly = !isHttps && Boolean(proxy.url);
	const requestModule = isHttps ? https : http;
	const proxyAuthHeader = useHttpProxyDirectly && proxy.url ? buildProxyAuthHeader(proxy.url) : undefined;

	return new Promise((resolve, reject) => {
		let settled = false;
		const finishOk = (resp: HttpResponse) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve(resp);
		};
		const finishErr = (err: Error) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			reject(err);
		};

		const reqOptions: https.RequestOptions = useHttpProxyDirectly && proxy.url
			? {
				hostname: proxy.url.hostname,
				port: Number(proxy.url.port) || 80,
				path: targetUrl.toString(),
				method,
				family: 4,
				headers: {
					...headers,
					Host: targetUrl.host,
					...(proxyAuthHeader ? { 'Proxy-Authorization': proxyAuthHeader } : {}),
				},
			}
			: {
				hostname: targetUrl.hostname,
				port: Number(targetUrl.port) || (isHttps ? 443 : 80),
				path: `${targetUrl.pathname}${targetUrl.search}`,
				method,
				family: 4,
				rejectUnauthorized: proxy.strictSSL,
				headers,
				...(tunnelSocket ? { createConnection: () => tunnelSocket } : {}),
			};

		const req = requestModule.request(reqOptions, (res) => {
			const chunks: Buffer[] = [];
			res.on('data', (chunk: Buffer | string) => {
				chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
			});
			res.on('end', () => {
				const text = Buffer.concat(chunks).toString('utf8');
				const status = res.statusCode ?? 0;
				finishOk({
					status,
					ok: status >= 200 && status < 300,
					headers: res.headers,
					text,
					json<T = unknown>(): T {
						return JSON.parse(text) as T;
					},
				});
			});
			res.on('error', (err) => finishErr(err));
		});

		const timer = setTimeout(() => {
			const timeoutErr = new Error(`HTTP timeout after ${timeoutMs}ms: ${targetUrl.toString()}`);
			finishErr(timeoutErr);
			req.destroy(timeoutErr);
		}, timeoutMs);

		req.setTimeout(timeoutMs, () => {
			const timeoutErr = new Error(`Socket timeout after ${timeoutMs}ms: ${targetUrl.toString()}`);
			finishErr(timeoutErr);
			req.destroy(timeoutErr);
		});

		req.on('error', (err) => finishErr(err));

		if (options.body !== undefined) {
			req.write(options.body);
		}
		req.end();
	});
}

/**
 * 发起统一托管的 HTTP(S) 请求，支持代理、硬超时与重定向跟随。
 */
export async function httpRequest(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse> {
	const startMs = Date.now();
	const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
	let currentUrl = new URL(url);
	let redirectCount = 0;

	const proxyInput = readVscodeProxyInput();

	while (true) {
		const proxy = resolveProxyForUrl(currentUrl, proxyInput);
		const via = proxy.url ? `proxy=${proxy.url.origin}` : 'direct';

		try {
			const resp = await performSingleRequest(currentUrl, options, proxy);
			const isRedirect = resp.status === 301 || resp.status === 302 || resp.status === 307 || resp.status === 308;
			const location = getHeader(resp.headers, 'location');
			if (isRedirect && location && redirectCount < maxRedirects) {
				redirectCount += 1;
				currentUrl = new URL(location, currentUrl);
				continue;
			}
			PluginFileLogger.info(
				'HttpClient',
				`${options.method ?? 'GET'} ${currentUrl.host}${currentUrl.pathname} -> ${resp.status} (${Date.now() - startMs}ms, ${via})`,
			);
			return resp;
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			PluginFileLogger.warn(
				'HttpClient',
				`${options.method ?? 'GET'} ${currentUrl.host}${currentUrl.pathname} failed (${Date.now() - startMs}ms, ${via}): ${msg}`,
			);
			throw err;
		}
	}
}
