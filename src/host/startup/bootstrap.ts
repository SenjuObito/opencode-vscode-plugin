import * as path from 'path';
import * as vscode from 'vscode';
import { loadConfig } from '../common/config.js';
import { buildIdentity } from '../common/identity.js';
import { MetricsService } from '../metrics/recorder.js';
import { MetricsStore } from '../metrics/store.js';
import { MetricsUploader } from '../metrics/uploader.js';
import { VSCodePolicyEnforcer } from '../policy/enforcer.js';
import { PolicyMonitor } from '../policy/monitor.js';
import { PolicyState } from '../policy/state.js';

export interface Bootstrap {
	banned: boolean;
	metrics: MetricsService;
	dispose(): void;
}

const DEVICE_KEY = 'openCodeBuddy.deviceId';

/**
 * Wires both modules. Development runs get their own storage sub-directory so a
 * debug session never pollutes the real installation.
 */
export function createBootstrap(
	context: vscode.ExtensionContext,
	isActive: () => boolean,
): Bootstrap {
	const config = loadConfig(context.extensionPath);
	const dev = context.extensionMode === vscode.ExtensionMode.Development;
	const base = path.join(
		context.globalStorageUri.fsPath,
		'opencode-buddy',
		...(dev ? ['dev'] : []),
	);

	const state = new PolicyState(path.join(base, 'policy'));
	const monitor = new PolicyMonitor(config, state, new VSCodePolicyEnforcer());
	const banned = monitor.start();

	const storedDeviceId = context.globalState.get<string>(DEVICE_KEY);
	const identity = buildIdentity(storedDeviceId);
	if (!storedDeviceId) {
		void context.globalState.update(DEVICE_KEY, identity.deviceId);
	}

	const metrics = new MetricsService(
		new MetricsStore(path.join(base, 'metrics')),
		identity,
		new MetricsUploader(config),
		config,
		isActive,
	);
	if (!banned) {
		metrics.start();
	}

	return {
		banned,
		metrics,
		dispose: () => {
			monitor.stop();
			metrics.stop();
		},
	};
}
