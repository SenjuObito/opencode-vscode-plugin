import { describe, expect, it } from 'vitest';
import { resolveProxyForUrl, shouldBypassProxy } from '../../../src/host/net/proxyConfig';
import { parseSponsorsMarkdown } from '../../../src/host/handlers/SponsorsHandler';

describe('host/net/proxyConfig', () => {
  it('prefers VS Code http.proxy over environment variables', () => {
    const resolved = resolveProxyForUrl('https://api.github.com/repos/a/b', {
      vscodeProxy: 'http://127.0.0.1:7890',
      vscodeStrictSSL: false,
      env: { HTTPS_PROXY: 'http://127.0.0.1:1080' },
    });
    expect(resolved.url?.origin).toBe('http://127.0.0.1:7890');
    expect(resolved.strictSSL).toBe(false);
  });

  it('falls back to HTTPS_PROXY / HTTP_PROXY / ALL_PROXY env vars', () => {
    expect(
      resolveProxyForUrl('https://api.github.com', {
        env: { HTTPS_PROXY: 'http://127.0.0.1:8080' },
      }).url?.origin,
    ).toBe('http://127.0.0.1:8080');

    expect(
      resolveProxyForUrl('https://api.github.com', {
        env: { all_proxy: 'http://127.0.0.1:9090' },
      }).url?.origin,
    ).toBe('http://127.0.0.1:9090');
  });

  it('bypasses proxy when hostname matches NO_PROXY', () => {
    expect(shouldBypassProxy('localhost', 'localhost,127.0.0.1')).toBe(true);
    expect(shouldBypassProxy('sub.example.com', '.example.com')).toBe(true);
    expect(shouldBypassProxy('api.github.com', 'localhost,127.0.0.1')).toBe(false);

    const resolved = resolveProxyForUrl('https://api.github.com', {
      vscodeProxy: 'http://127.0.0.1:7890',
      env: { NO_PROXY: 'github.com' },
    });
    expect(resolved.url).toBeNull();
  });
});

describe('parseSponsorsMarkdown', () => {
  it('parses markdown table rows with amounts and Chinese/ISO/missing dates', () => {
    const md = [
      '| 名称 | 金额 | 日期 |',
      '|------|------|------|',
      '| 我不是假老练 | ￥18.80 | - |',
      '| 9* | ￥130 | 2026年12月30日 |',
      '| *曦 | ￥100 | 2026-12-31 |',
    ].join('\n');

    expect(parseSponsorsMarkdown(md)).toEqual([
      { id: 'sponsor-1-legacy', order: 1, name: '我不是假老练', amount: 18.8, amountLabel: '￥18.80', date: null },
      { id: 'sponsor-2-2026-12-30', order: 2, name: '9*', amount: 130, amountLabel: '￥130', date: '2026-12-30' },
      { id: 'sponsor-3-2026-12-31', order: 3, name: '*曦', amount: 100, amountLabel: '￥100', date: '2026-12-31' },
    ]);
  });
});
