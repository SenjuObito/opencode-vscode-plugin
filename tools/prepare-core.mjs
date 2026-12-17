/**
 * tools/prepare-core.mjs
 *
 * 准备 opencode-buddy-core 运行时到 dist/opencode-buddy-core/，用于打包 VSIX。
 *
 * 优先级策略：
 * 1. 环境变量 OPENCODE_DEV_BRIDGE_ZIP：指定了已存在的 zip 则直接解压
 * 2. 本地同级目录 ../opencode-buddy-core：仅本地开发使用；CI 强制跳过
 * 3. 远端下载（CI / 纯净环境）：
 *    - OPENCODE_CORE_TAG 指定 tag（Release workflow 解析 latest 后传入）
 *    - 否则 CI 中解析 GitHub 最新 release
 *    - 本地无指定时回退到 package.json 中的固定 tag
 *    下载 ai-bridge.zip 与 ai-bridge.hash，校验 SHA-256 后解压
 *
 * 实际使用的 core 版本写入 dist/opencode-buddy-core/core-version.txt，
 * 由 Release workflow 校验，避免再次发布协议不匹配的包。
 */

import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = resolve(__dirname, '..');
const targetCoreDir = join(rootDir, 'dist', 'opencode-buddy-core');
const siblingCoreDir = resolve(rootDir, '..', 'opencode-buddy-core');
const coreRepoSlug = 'SenjuObito/opencode-buddy-core';
const coreVersionFileName = 'core-version.txt';
const isCI = process.env.GITHUB_ACTIONS === 'true';

console.log('[prepare-core] Target directory:', targetCoreDir);
console.log(`[prepare-core] Environment: ${isCI ? 'CI' : 'local'}`);

function normalizeTag(value) {
	const tag = String(value || '').trim();
	if (!tag) {
		return null;
	}
	return tag.startsWith('v') ? tag : `v${tag}`;
}

/** package.json 中固定的 core tag，仅作为本地兜底。 */
function getCoreTagFromPackageJson() {
	try {
		const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));
		const dep = pkg.dependencies?.['opencode-buddy-core'] || '';
		const match = dep.match(/#(v?[0-9.]+.*)$/);
		if (match) {
			return normalizeTag(match[1]);
		}
	} catch {
		// fallback
	}
	return 'v1.0.0';
}

/** 查询 core 仓库的最新 release tag。CI 中解析失败必须失败，不能静默打旧包。 */
async function resolveLatestCoreTag() {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 15000);
	try {
		const headers = {
			Accept: 'application/vnd.github+json',
			'User-Agent': 'opencode-buddy-vscode-build',
		};
		const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
		if (token) {
			headers.Authorization = `Bearer ${token}`;
		}
		const res = await fetch(`https://api.github.com/repos/${coreRepoSlug}/releases/latest`, {
			headers,
			signal: controller.signal,
		});
		if (!res.ok) {
			throw new Error(`GitHub releases API returned HTTP ${res.status}`);
		}
		const data = await res.json();
		return normalizeTag(data?.tag_name);
	} finally {
		clearTimeout(timer);
	}
}

async function resolveRemoteTag() {
	const explicit = normalizeTag(process.env.OPENCODE_CORE_TAG);
	if (explicit) {
		return { tag: explicit, source: 'OPENCODE_CORE_TAG' };
	}
	if (isCI) {
		const latest = await resolveLatestCoreTag();
		if (!latest) {
			throw new Error('could not resolve the latest opencode-buddy-core release');
		}
		return { tag: latest, source: 'GitHub releases/latest' };
	}
	return { tag: getCoreTagFromPackageJson(), source: 'package.json' };
}

/**
 * 收集 core 的运行时源码文件（排除测试、node_modules、dist、.git）。
 *
 * 只比较入口文件的 mtime 会漏掉 services/** 的改动，导致 VSIX 里打进上一次
 * 的旧 zip；这里把所有会被打包的源码都纳入重建判定。
 */
function collectCoreSourceFiles(dir, out = []) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			collectCoreSourceFiles(full, out);
		} else if (entry.isFile()
			&& /\.(js|cjs|mjs)$/.test(entry.name)
			&& !/\.test\./.test(entry.name)) {
			out.push(full);
		}
	}
	return out;
}

function extractZip(zipPath, destDir) {
	console.log(`[prepare-core] Extracting ${zipPath} to ${destDir}...`);
	if (existsSync(destDir)) {
		rmSync(destDir, { recursive: true, force: true });
	}
	mkdirSync(destDir, { recursive: true });

	if (process.platform === 'win32') {
		execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${destDir}' -Force"`, {
			stdio: 'inherit',
		});
	} else {
		execSync(`unzip -q -o "${zipPath}" -d "${destDir}"`, {
			stdio: 'inherit',
		});
	}
}

async function downloadFile(url, destPath) {
	console.log(`[prepare-core] Downloading from ${url}...`);
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 120000);
	try {
		const response = await fetch(url, { redirect: 'follow', signal: controller.signal });
		if (!response.ok) {
			throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
		}
		const arrayBuffer = await response.arrayBuffer();
		writeFileSync(destPath, Buffer.from(arrayBuffer));
		console.log(`[prepare-core] Downloaded ${(arrayBuffer.byteLength / 1024).toFixed(1)} KB`);
	} finally {
		clearTimeout(timer);
	}
}

/** 用 release 附带的 ai-bridge.hash 校验下载的 zip，防止拿到损坏/被替换的包。 */
async function verifyZipHash(zipPath, tag, required) {
	const hashUrl = `https://github.com/${coreRepoSlug}/releases/download/${tag}/ai-bridge.hash`;
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 20000);
		let text;
		try {
			const response = await fetch(hashUrl, { redirect: 'follow', signal: controller.signal });
			if (!response.ok) {
				throw new Error(`HTTP ${response.status}`);
			}
			text = await response.text();
		} finally {
			clearTimeout(timer);
		}
		const expected = text.trim().split(/\s+/)[0].toLowerCase();
		if (!/^[0-9a-f]{64}$/.test(expected)) {
			throw new Error(`unexpected hash payload: ${expected.slice(0, 40)}`);
		}
		const actual = createHash('sha256').update(readFileSync(zipPath)).digest('hex');
		if (actual !== expected) {
			throw new Error(`SHA-256 mismatch: expected ${expected}, got ${actual}`);
		}
		console.log(`[prepare-core] ✓ SHA-256 verified (${actual.slice(0, 12)}...)`);
	} catch (err) {
		if (required) {
			throw new Error(`failed to verify ${tag} archive: ${err.message}`);
		}
		console.warn(`[prepare-core] WARN: could not verify ${tag} archive: ${err.message}`);
	}
}

function writeCoreVersion(tag) {
	writeFileSync(join(targetCoreDir, coreVersionFileName), `${tag}\n`, 'utf8');
}

function verify() {
	const daemonFile = join(targetCoreDir, 'daemon.js');
	const sdkDir = join(targetCoreDir, 'node_modules', '@opencode-ai', 'sdk');
	if (!existsSync(daemonFile)) {
		throw new Error(`daemon.js not found at ${daemonFile}`);
	}
	if (!existsSync(sdkDir)) {
		throw new Error(`@opencode-ai/sdk not found at ${sdkDir}`);
	}
	const markerFile = join(targetCoreDir, 'utils', 'marker-protocol.js');
	if (!existsSync(markerFile)) {
		throw new Error(`marker-protocol.js not found at ${markerFile}`);
	}
	const marker = readFileSync(markerFile, 'utf8');
	for (const fn of ['emitRecord', 'emitTurnStart', 'emitPartDelta', 'emitRecordRemoved']) {
		if (!marker.includes(fn)) {
			throw new Error(`core is too old: marker-protocol.js is missing ${fn} (record-level transcript protocol required)`);
		}
	}
	const versionFile = join(targetCoreDir, coreVersionFileName);
	const version = existsSync(versionFile) ? readFileSync(versionFile, 'utf8').trim() : 'unknown';
	console.log(`[prepare-core] ✓ opencode-buddy-core runtime successfully prepared (version: ${version})`);
}

async function main() {
	// 确保 dist 目录存在
	mkdirSync(join(rootDir, 'dist'), { recursive: true });

	// 优先级 1: 环境变量指定 ZIP
	const customZip = process.env.OPENCODE_DEV_BRIDGE_ZIP;
	if (customZip && existsSync(customZip)) {
		console.log(`[prepare-core] Priority 1: Using custom zip from env: ${customZip}`);
		extractZip(customZip, targetCoreDir);
		writeCoreVersion('custom');
		verify();
		return;
	}

	const explicitTag = normalizeTag(process.env.OPENCODE_CORE_TAG);

	// 优先级 2: 本地同级仓库（仅本地开发；CI 或显式指定 tag 时跳过）
	if (!isCI && !explicitTag && existsSync(siblingCoreDir) && existsSync(join(siblingCoreDir, 'daemon.js'))) {
		console.log(`[prepare-core] Priority 2: Found local sibling core repo at ${siblingCoreDir}`);
		const localZip = join(siblingCoreDir, 'dist', 'ai-bridge.zip');
		const packScript = join(siblingCoreDir, 'scripts', 'pack-zip.mjs');

		// 检查是否需要重新打包 local zip
		let needPack = !existsSync(localZip);
		if (!needPack && existsSync(packScript)) {
			readFileSync(localZip); // check readable
			const keyFiles = [
				join(siblingCoreDir, 'daemon.js'),
				join(siblingCoreDir, 'package.json'),
				packScript,
				...collectCoreSourceFiles(join(siblingCoreDir, 'services')),
				...collectCoreSourceFiles(join(siblingCoreDir, 'utils')),
				...collectCoreSourceFiles(join(siblingCoreDir, 'channels')),
				...collectCoreSourceFiles(join(siblingCoreDir, 'config')),
			];
			// 如果源码比 zip 新，重新构建
			const zipMtime = statSync(localZip).mtimeMs;
			needPack = keyFiles.some((f) => existsSync(f) && statSync(f).mtimeMs > zipMtime);
		}

		if (needPack && existsSync(packScript)) {
			console.log('[prepare-core] Packaging local opencode-buddy-core into zip...');
			execSync('npm run pack:zip', { cwd: siblingCoreDir, stdio: 'inherit' });
		}

		if (existsSync(localZip)) {
			extractZip(localZip, targetCoreDir);
			writeCoreVersion('local');
			verify();
			return;
		}
	}

	// 优先级 3: 远端下载（CI / 纯净环境）
	const { tag, source } = await resolveRemoteTag();
	const downloadUrl = `https://github.com/${coreRepoSlug}/releases/download/${tag}/ai-bridge.zip`;
	const tempZip = join(rootDir, 'dist', `core-${tag}.zip`);

	console.log(`[prepare-core] Priority 3: Remote download of ${tag} (source: ${source})...`);
	try {
		await downloadFile(downloadUrl, tempZip);
		await verifyZipHash(tempZip, tag, isCI || Boolean(explicitTag));
		extractZip(tempZip, targetCoreDir);
		rmSync(tempZip, { force: true });
		writeCoreVersion(tag);
		verify();
	} catch (err) {
		rmSync(tempZip, { force: true });
		throw new Error(`Failed to prepare opencode-buddy-core ${tag}: ${err.message}`);
	}
}

main().catch((err) => {
	console.error('[prepare-core] Uncaught error:', err);
	process.exit(1);
});
