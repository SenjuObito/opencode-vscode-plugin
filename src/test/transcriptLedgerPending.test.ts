import * as assert from 'assert';
import { TranscriptLog } from '../host/session/TranscriptLog';

/**
 * The host writes the prompt into the ledger when the user sends it. The
 * engine's user record later replaces that provisional row by identity, in send
 * order. No view-side copy, no text matching.
 */
suite('TranscriptLog pending prompts', () => {
	test('engine user record replaces the pending prompt by identity', () => {
		const log = new TranscriptLog();
		log.beginPendingUserMessage('local-1', 'hi');
		assert.deepStrictEqual(log.ids(), ['local-1']);

		log.confirmPendingUserMessage('m1');
		log.upsert({
			id: 'm1',
			role: 'user',
			createdAt: 20,
			completedAt: 0,
			parts: [{ id: 'p1', type: 'text', text: 'hi' }],
		});

		assert.deepStrictEqual(log.ids(), ['m1']);
		assert.strictEqual(log.get('local-1'), undefined);
	});

	test('turn start moves the pending prompt to the engine identity', () => {
		const log = new TranscriptLog();
		log.beginPendingUserMessage('local-req-1', 'hi', 'req-1');
		const createdAt = log.get('local-req-1')?.createdAt;

		assert.strictEqual(log.adoptPendingUserMessage('req-1', 'msg_prompt'), true);

		assert.deepStrictEqual(log.ids(), ['msg_prompt']);
		const adopted = log.get('msg_prompt');
		assert.strictEqual(adopted?.role, 'user');
		assert.strictEqual(adopted?.turnID, 'msg_prompt');
		assert.strictEqual(adopted?.createdAt, createdAt);
		assert.strictEqual(adopted?.parts[0]?.text, 'hi');
		assert.strictEqual(log.get('local-req-1'), undefined);
	});

	test('daemon request id is aliased to the host prompt row', () => {
		const log = new TranscriptLog();
		log.beginPendingUserMessage('local-queue-1', 'hi', 'queue-1');
		log.aliasPendingRequest('1', 'queue-1');

		assert.strictEqual(log.adoptPendingUserMessage('1', 'msg_prompt'), true);

		assert.deepStrictEqual(log.ids(), ['msg_prompt']);
		assert.strictEqual(log.get('msg_prompt')?.parts[0]?.text, 'hi');
	});

	test('daemon request id is aliased to the host record id', () => {
		const log = new TranscriptLog();
		log.beginPendingUserMessage('local-queue-1', 'hi', 'queue-1');
		log.aliasPendingRequest('2', 'local-queue-1');

		assert.strictEqual(log.adoptPendingUserMessage('2', 'msg_prompt'), true);

		assert.deepStrictEqual(log.ids(), ['msg_prompt']);
		assert.strictEqual(log.get('msg_prompt')?.parts[0]?.text, 'hi');
	});

	test('turn start uses the request id instead of the oldest prompt', () => {
		const log = new TranscriptLog();
		log.beginPendingUserMessage('local-a', 'first', 'req-a');
		log.beginPendingUserMessage('local-b', 'second', 'req-b');

		assert.strictEqual(log.adoptPendingUserMessage('req-b', 'msg_b'), true);

		assert.ok(log.get('local-a'));
		assert.ok(log.get('msg_b'));
		assert.strictEqual(log.get('local-b'), undefined);
		assert.strictEqual(log.get('msg_b')?.parts[0]?.text, 'second');
	});

	test('engine parts replace the synthetic prompt text', () => {
		const log = new TranscriptLog();
		log.upsertUserMessage('m1', 'hi');
		assert.strictEqual(log.get('m1')?.parts.length, 1);
		assert.strictEqual(log.get('m1')?.parts[0].id, 'user-prompt');

		log.upsert({
			id: 'm1',
			role: 'user',
			createdAt: 20,
			completedAt: 0,
			parts: [{ id: 'p1', type: 'text', text: 'hi' }],
		});

		assert.strictEqual(log.get('m1')?.parts.length, 1);
		assert.strictEqual(log.get('m1')?.parts[0].id, 'p1');
	});

	test('a prompt the engine never echoed keeps its place', () => {
		const log = new TranscriptLog();
		log.beginPendingUserMessage('local-1', 'hi');

		assert.deepStrictEqual(log.ids(), ['local-1']);
		assert.strictEqual(log.get('local-1')?.parts[0].text, 'hi');
	});

	test('history recovers the prompt turn id for every assistant row', () => {
		const log = new TranscriptLog();
		const entry = (id: string, role: string, created: number) => ({
			info: { id, role, time: { created } },
			parts: [{ id: `${id}-text`, type: 'text', text: id }],
		});

		log.resetFromEngineEntries([
			entry('u1', 'user', 10),
			entry('a1', 'assistant', 20),
			entry('a2', 'assistant', 30),
			entry('u2', 'user', 40),
			entry('a3', 'assistant', 50),
		], false);

		assert.strictEqual(log.get('u1')?.turnID, 'u1');
		assert.strictEqual(log.get('a1')?.turnID, 'u1');
		assert.strictEqual(log.get('a2')?.turnID, 'u1');
		assert.strictEqual(log.get('u2')?.turnID, 'u2');
		assert.strictEqual(log.get('a3')?.turnID, 'u2');
	});

	test('shell history row becomes the user turn boundary', () => {
		const log = new TranscriptLog();
		const entry = (id: string, type: string, created: number) => ({
			info: { id, type, time: { created } },
			parts: [{ id: `${id}-text`, type: 'text', text: id }],
		});

		log.resetFromEngineEntries([
			entry('sh1', 'shell', 10),
			entry('a1', 'assistant', 20),
		], false);

		assert.strictEqual(log.get('sh1')?.role, 'user');
		assert.strictEqual(log.get('sh1')?.turnID, 'sh1');
		assert.strictEqual(log.get('a1')?.turnID, 'sh1');
	});
});
