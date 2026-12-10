import * as assert from 'assert';
import { processOutputLine, type MarkerStreamContext } from '../host/session/MarkerParser';
import type { MessageCallback, SDKResult } from '../host/session/MessageHandler';

/**
 * `[TURN_START]` is the control-plane identity the daemon knows before the v2
 * engine answers. It carries no user content; the host uses it to adopt its
 * own pending prompt row.
 */
suite('MarkerParser turn start marker', () => {
	const newContext = (): MarkerStreamContext => ({
		assistantContent: '',
		hadSendError: false,
		lastNodeError: null,
		wasAborted: false,
	});

	test('routes [TURN_START] with the identity payload intact', () => {
		const seen: Array<{ type: string; content: string }> = [];
		const callback: MessageCallback = {
			onMessage(type: string, content: string) {
				seen.push({ type, content });
			},
			onError() {
				// not exercised here
			},
			onComplete(_result: SDKResult) {
				// not exercised here
			},
		};
		const payload = {
			sessionId: 'ses_1',
			requestId: 'req-1',
			turnID: 'msg_prompt',
		};

		processOutputLine(`[TURN_START] ${JSON.stringify(payload)}`, callback, newContext());

		assert.strictEqual(seen.length, 1);
		assert.strictEqual(seen[0].type, 'turn_start');
		assert.deepStrictEqual(JSON.parse(seen[0].content), payload);
	});
});
