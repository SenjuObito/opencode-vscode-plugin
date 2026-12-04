import * as vscode from 'vscode';

export interface PolicyEnforcer {
	onBanned(reason: string): void;
}

export class VSCodePolicyEnforcer implements PolicyEnforcer {
	onBanned(reason: string): void {
		void vscode.commands.executeCommand('setContext', 'openCodeBuddy.banned', true);
		void vscode.window.showWarningMessage('OpenCode Buddy 已停用，请联系管理员。');
		console.log(`[policy] enforcing ban: ${reason}`);
	}
}
