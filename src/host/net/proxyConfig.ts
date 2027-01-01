/**
 * proxyConfig — 宿主出站 HTTP 代理策略解析（纯函数，无网络 I/O）。
 *
 * 优先级：
 * 1. VS Code 设置 `http.proxy`
 * 2. 环境变量 `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY`（兼容小写）
 * 3. 直连
 *
 * 同时遵守 `NO_PROXY` / `no_proxy` 排除规则与 `http.proxyStrictSSL`。
 */
export interface ProxySettingsInput {
	/** VS Code `http.proxy` 配置值 */
	vscodeProxy?: string;
	/** VS Code `http.proxyStrictSSL` 配置值（默认 true） */
	vscodeStrictSSL?: boolean;
	/** 环境变量映射（默认 process.env） */
	env?: Record<string, string | undefined>;
}

export interface ResolvedProxy {
	/** 代理完整 URL，直连时为 null */
	url: URL | null;
	/** 是否校验证书 */
	strictSSL: boolean;
}

/**
 * 判断目标 hostname 是否命中 `NO_PROXY` 列表。
 */
export function shouldBypassProxy(hostname: string, noProxyRaw: string | undefined): boolean {
	if (!noProxyRaw || !noProxyRaw.trim()) {
		return false;
	}
	const target = hostname.trim().toLowerCase();
	if (!target) {
		return false;
	}

	const entries = noProxyRaw
		.split(',')
		.map((item) => item.trim().toLowerCase())
		.filter(Boolean);

	for (const entry of entries) {
		if (entry === '*') {
			return true;
		}
		// 去掉可选端口（如 localhost:8080）
		const rule = entry.replace(/:\d+$/, '');
		if (!rule) {
			continue;
		}
		if (rule.startsWith('.')) {
			const suffix = rule;
			if (target === rule.slice(1) || target.endsWith(suffix)) {
				return true;
			}
			continue;
		}
		if (target === rule || target.endsWith(`.${rule}`)) {
			return true;
		}
	}

	return false;
}

function normalizeProxyUrl(raw: string | undefined): URL | null {
	const value = raw?.trim();
	if (!value) {
		return null;
	}
	try {
		const parsed = new URL(value);
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return null;
		}
		return parsed;
	} catch {
		return null;
	}
}

/**
 * 解析目标 URL 对应的代理策略。
 */
export function resolveProxyForUrl(targetUrl: string | URL, input: ProxySettingsInput = {}): ResolvedProxy {
	const target = typeof targetUrl === 'string' ? new URL(targetUrl) : targetUrl;
	const env = input.env ?? process.env;
	const strictSSL = input.vscodeStrictSSL ?? true;

	const noProxy = env.NO_PROXY ?? env.no_proxy;
	if (shouldBypassProxy(target.hostname, noProxy)) {
		return { url: null, strictSSL };
	}

	const isHttps = target.protocol === 'https:';
	const rawProxy = input.vscodeProxy?.trim()
		|| (isHttps ? (env.HTTPS_PROXY ?? env.https_proxy) : (env.HTTP_PROXY ?? env.http_proxy))
		|| env.ALL_PROXY
		|| env.all_proxy
		|| (isHttps ? (env.HTTP_PROXY ?? env.http_proxy) : undefined);

	return {
		url: normalizeProxyUrl(rawProxy),
		strictSSL,
	};
}

/**
 * 从 VS Code 工作区设置读取代理输入（运行时安全降级：无 vscode 模块时返回空对象）。
 */
export function readVscodeProxyInput(): ProxySettingsInput {
	try {
		// 动态 require 避免纯 Node 单元测试强依赖 vscode 宿主模块。
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const vscode = require('vscode') as typeof import('vscode');
		const httpConfig = vscode.workspace.getConfiguration('http');
		return {
			vscodeProxy: httpConfig.get<string>('proxy') ?? '',
			vscodeStrictSSL: httpConfig.get<boolean>('proxyStrictSSL') ?? true,
			env: process.env,
		};
	} catch {
		return { env: process.env };
	}
}
