/**
 * SkillHandler — opencode skill management handler.
 *
 * Handles 5 wire message types:
 *   get_all_skills  → scan skills dir, return full config
 *   import_skill    → show file dialog, copy to skills dir
 *   delete_skill    → validate + delete skill directory
 *   toggle_skill    → move between enabled/disabled dirs
 *   open_skill      → open SKILL.md in VS Code editor
 *
 * Port of cc-gui `handler/SkillHandler.java` for opencode-only.
 */
import * as vscode from 'vscode';
import { BaseMessageHandler } from '../router/MessageHandler';
import { HandlerContext } from '../router/HandlerContext';
import { SkillService } from '../services/SkillService';
import type { SkillScope } from '../services/SkillService';

const SUPPORTED_TYPES = ['get_all_skills', 'import_skill', 'delete_skill', 'toggle_skill', 'open_skill'];

export class SkillHandler extends BaseMessageHandler {
	private refreshTimers: NodeJS.Timeout[] = [];

	constructor(context: HandlerContext) {
		super(context);
	}

	getSupportedTypes(): string[] {
		return SUPPORTED_TYPES;
	}

	handle(type: string, content: string): boolean {
		switch (type) {
			case 'get_all_skills':
				void this.handleGetAllSkills();
				return true;
			case 'import_skill':
				void this.handleImportSkill(content);
				return true;
			case 'delete_skill':
				void this.handleDeleteSkill(content);
				return true;
			case 'toggle_skill':
				void this.handleToggleSkill(content);
				return true;
			case 'open_skill':
				void this.handleOpenSkill(content);
				return true;
			default:
				return false;
		}
	}

	// ── get_all_skills ────────────────────────────────────────────────────

	private async handleGetAllSkills(): Promise<void> {
		const workspaceRoot = this.context.resolveEffectiveWorkingDirectory();
		const daemon = this.context.getDaemon();
		if (!daemon) {
			this.callJavaScript('updateSkills', JSON.stringify({ global: {}, local: {}, builtin: {}, user: {}, repo: {} }));
			return;
		}
		const chunks: string[] = [];
		const params: Record<string, unknown> = {};
		if (workspaceRoot) {
			params.directory = workspaceRoot;
		}
		void daemon.request('opencode.listSkills', params, {
			onLine: (line) => chunks.push(line),
			onError: () => {
				this.callJavaScript('updateSkills', JSON.stringify({ global: {}, local: {}, builtin: {}, user: {}, repo: {} }));
			},
			onComplete: (success) => {
				if (!success) {
					this.callJavaScript('updateSkills', JSON.stringify({ global: {}, local: {}, builtin: {}, user: {}, repo: {} }));
					return;
				}
				const payload = extractJsonObject(chunks.join('\n'));
				const rawSkills = payload && Array.isArray(payload.skills) ? payload.skills : [];
				const globalMap: Record<string, Record<string, unknown>> = {};
				const localMap: Record<string, Record<string, unknown>> = {};
				const builtinMap: Record<string, Record<string, unknown>> = {};

				const normalizedWs = workspaceRoot ? workspaceRoot.replace(/\/+$/, '') : '';
				for (const item of rawSkills) {
					if (!item || typeof item !== 'object') {
						continue;
					}
					const rec = item as Record<string, unknown>;
					const skillId = typeof rec.id === 'string' && rec.id.trim() !== ''
						? rec.id.trim()
						: (typeof rec.name === 'string' ? rec.name.trim() : '');
					if (!skillId) {
						continue;
					}
					const name = typeof rec.name === 'string' && rec.name.trim() !== '' ? rec.name.trim() : skillId;
					const description = typeof rec.description === 'string' ? rec.description : '';
					const rawPath = typeof rec.path === 'string' ? rec.path : '';
					const isBuiltin = rawPath.startsWith('skill://');
					// opencode v2 `/api/skill` returns `.../dir/SKILL.md`; normalize to the skill directory
					// so toggle/delete move or remove the entire directory instead of only SKILL.md.
					const skillPath = isBuiltin ? rawPath : normalizeSkillTargetPath(rawPath);
					const isLocal = !isBuiltin && normalizedWs !== '' && skillPath.startsWith(normalizedWs);
					const scope = isBuiltin ? 'builtin' : (isLocal ? 'local' : 'global');
					const id = `${scope}-${skillId}`;
					const entry = {
						id,
						skillId,
						name,
						type: skillPath.endsWith('.md') ? 'file' : 'directory',
						scope,
						path: skillPath,
						enabled: true,
						readonly: isBuiltin,
						description,
					};
					if (isBuiltin) {
						builtinMap[id] = entry;
					} else if (isLocal) {
						localMap[id] = entry;
					} else {
						globalMap[id] = entry;
					}
				}

				// Merge plugin-managed disabled skills (`skills-disabled/`) so users can toggle them back on.
				void SkillService.getAllSkills(workspaceRoot).then((diskConfig) => {
					for (const s of Object.values(diskConfig.global ?? {})) {
						if (!s.enabled && !globalMap[s.id] && !Object.values(globalMap).some((x) => x.skillId === s.skillId)) {
							globalMap[s.id] = { ...s, readonly: false };
						}
					}
					for (const s of Object.values(diskConfig.local ?? {})) {
						if (!s.enabled && !localMap[s.id] && !Object.values(localMap).some((x) => x.skillId === s.skillId)) {
							localMap[s.id] = { ...s, readonly: false };
						}
					}
				}).finally(() => {
					this.callJavaScript('updateSkills', JSON.stringify({
						global: globalMap,
						local: localMap,
						builtin: builtinMap,
						user: {},
						repo: {},
					}));
				});
			},
		});
	}

	private scheduleSkillRefresh(): void {
		for (const timer of this.refreshTimers) {
			clearTimeout(timer);
		}
		this.refreshTimers = [
			setTimeout(() => {
				void this.handleGetAllSkills();
			}, 900),
			setTimeout(() => {
				void this.handleGetAllSkills();
			}, 2500),
		];
	}

	// ── import_skill ──────────────────────────────────────────────────────

	private async handleImportSkill(content: string): Promise<void> {
		let scope: SkillScope = 'global';
		try {
			const json = JSON.parse(content) as Record<string, unknown>;
			if (typeof json.scope === 'string') {
				scope = json.scope as SkillScope;
			}
		} catch {
			// use default
		}

		// Show VS Code native file/folder picker
		const uris = await vscode.window.showOpenDialog({
			canSelectFiles: true,
			canSelectFolders: true,
			canSelectMany: true,
			openLabel: 'Import Skill',
			title: 'Select skill files or directories to import',
		});

		if (!uris || uris.length === 0) {
			// User cancelled
			return;
		}

		const sourcePaths = uris.map((uri) => uri.fsPath);

		try {
			const workspaceRoot = this.context.resolveEffectiveWorkingDirectory();
			const result = await SkillService.importSkills(sourcePaths, scope, workspaceRoot);
			this.callJavaScript('skillImportResult', JSON.stringify(result));

			// Refresh skill list after import (give OpenCode watcher a moment to emit skill.updated)
			if (result.count > 0) {
				this.scheduleSkillRefresh();
			}
		} catch (err) {
			console.error('[SkillHandler] import_skill failed:', err);
			this.callJavaScript('skillImportResult', JSON.stringify({
				success: false,
				count: 0,
				total: sourcePaths.length,
				imported: [],
				errors: [String(err)],
			}));
		}
	}

	// ── delete_skill ──────────────────────────────────────────────────────

	private async handleDeleteSkill(content: string): Promise<void> {
		let skillId = '';
		let displayName = '';
		let skillPath: string | null = null;
		let scope: SkillScope = 'global';
		let enabled = true;

		try {
			const json = JSON.parse(content) as Record<string, unknown>;
			// skillId 是磁盘标识；旧的 name 字段兼容保留
			if (typeof json.skillId === 'string' && json.skillId.trim() !== '') {
				skillId = json.skillId;
			} else if (typeof json.name === 'string') {
				skillId = json.name;
			}
			if (typeof json.name === 'string') {
				displayName = json.name;
			}
			if (typeof json.path === 'string' && json.path.trim() !== '') {
				skillPath = json.path;
			}
			if (typeof json.scope === 'string') {
				scope = json.scope as SkillScope;
			}
			if (typeof json.enabled === 'boolean') {
				enabled = json.enabled;
			}
		} catch {
			// invalid payload
		}

		if (!skillId) {
			this.callJavaScript('skillDeleteResult', JSON.stringify({
				success: false,
				error: 'Missing skill id',
			}));
			return;
		}

		// Confirm deletion
		const confirm = await vscode.window.showWarningMessage(
			`Delete skill "${displayName || skillId}"? This cannot be undone.`,
			{ modal: true },
			'Delete',
		);

		if (confirm !== 'Delete') {
			this.callJavaScript('skillDeleteResult', JSON.stringify({
				success: false,
				error: 'Cancelled by user',
			}));
			return;
		}

		try {
			const workspaceRoot = this.context.resolveEffectiveWorkingDirectory();
			const targetPath = skillPath ? normalizeSkillTargetPath(skillPath) : null;
			const result = await SkillService.deleteSkill(skillId, scope, enabled, workspaceRoot, targetPath);
			this.callJavaScript('skillDeleteResult', JSON.stringify(result));

			// Refresh skill list after deletion (give OpenCode watcher a moment to emit skill.updated)
			if (result.success) {
				this.scheduleSkillRefresh();
			}
		} catch (err) {
			console.error('[SkillHandler] delete_skill failed:', err);
			this.callJavaScript('skillDeleteResult', JSON.stringify({
				success: false,
				error: String(err),
			}));
		}
	}

	// ── toggle_skill ──────────────────────────────────────────────────────

	private async handleToggleSkill(content: string): Promise<void> {
		let skillId = '';
		let displayName = '';
		let skillPath: string | null = null;
		let scope: SkillScope = 'global';
		let currentEnabled = true;

		try {
			const json = JSON.parse(content) as Record<string, unknown>;
			// skillId 是磁盘标识；旧的 name 字段兼容保留
			if (typeof json.skillId === 'string' && json.skillId.trim() !== '') {
				skillId = json.skillId;
			} else if (typeof json.name === 'string') {
				skillId = json.name;
			}
			if (typeof json.name === 'string') {
				displayName = json.name;
			}
			if (typeof json.path === 'string' && json.path.trim() !== '') {
				skillPath = json.path;
			}
			if (typeof json.scope === 'string') {
				scope = json.scope as SkillScope;
			}
			if (typeof json.enabled === 'boolean') {
				currentEnabled = json.enabled;
			}
		} catch {
			// invalid payload
		}

		if (!skillId) {
			this.callJavaScript('skillToggleResult', JSON.stringify({
				success: false,
				error: 'Missing skill id',
			}));
			return;
		}

		try {
			const workspaceRoot = this.context.resolveEffectiveWorkingDirectory();
			const targetPath = skillPath ? normalizeSkillTargetPath(skillPath) : null;
			const result = await SkillService.toggleSkill(skillId, scope, currentEnabled, workspaceRoot, targetPath);
			this.callJavaScript('skillToggleResult', JSON.stringify({
				...result,
				skillId,
				name: displayName || skillId,
				enabled: !currentEnabled,
			}));

			// Refresh skill list after toggle (give OpenCode watcher a moment to emit skill.updated)
			if (result.success) {
				this.scheduleSkillRefresh();
			}
		} catch (err) {
			console.error('[SkillHandler] toggle_skill failed:', err);
			this.callJavaScript('skillToggleResult', JSON.stringify({
				success: false,
				error: String(err),
			}));
		}
	}

	// ── open_skill ────────────────────────────────────────────────────────

	private async handleOpenSkill(content: string): Promise<void> {
		let path = '';
		try {
			const json = JSON.parse(content) as Record<string, unknown>;
			if (typeof json.path === 'string') {
				path = json.path;
			}
		} catch {
			path = content;
		}

		if (!path) {
			return;
		}

		const openPath = await SkillService.resolveOpenPath(path);
		if (openPath) {
			this.context.getFileOps().openFile(openPath);
		} else {
			vscode.window.showWarningMessage(`Skill file not found: ${path}`);
		}
	}
}

function normalizeSkillTargetPath(rawPath: string): string {
	return rawPath.replace(/\/SKILL\.md$/i, '');
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
	if (!raw || raw.trim() === '') {
		return null;
	}
	const lines = raw.split(/\r?\n/);
	for (let i = lines.length - 1; i >= 0; i--) {
		const line = lines[i].trim();
		if (!line.startsWith('{') || !line.endsWith('}')) {
			continue;
		}
		try {
			const obj = JSON.parse(line) as Record<string, unknown>;
			if (obj && (obj.skills !== undefined || obj.success !== undefined)) {
				return obj;
			}
		} catch {
			// skip non-JSON lines
		}
	}
	return null;
}
