import * as assert from 'assert';
import { TranscriptLog } from '../host/session/TranscriptLog';

/**
 * A committed revert deletes the boundary and every later row on the engine.
 * The host ledger must apply the same fact; otherwise clearing the boundary in
 * the view exposes the stale rows and the voided cards reappear.
 */
suite('TranscriptLog revert trim', () => {
	function upsert(log: TranscriptLog, id: string, role: string, createdAt: number): void {
		log.upsert({
			id,
			role,
			status: 'complete',
			createdAt,
			completedAt: 0,
			parts: [],
		});
	}

	test('drops the boundary and every later record', () => {
		const log = new TranscriptLog();
		upsert(log, 'm1', 'user', 10);
		upsert(log, 'm2', 'assistant', 20);
		upsert(log, 'm3', 'user', 30);
		upsert(log, 'm4', 'assistant', 40);
		log.drainChanges();

		assert.strictEqual(log.trimFrom('m3'), true);
		assert.deepStrictEqual(log.ids(), ['m1', 'm2']);

		const changes = log.drainChanges();
		assert.deepStrictEqual(changes.removed, ['m3', 'm4']);
	});

	test('an unknown boundary is a no-op', () => {
		const log = new TranscriptLog();
		upsert(log, 'm1', 'user', 10);
		log.drainChanges();

		assert.strictEqual(log.trimFrom('missing'), false);
		assert.strictEqual(log.trimFrom(''), false);
		assert.deepStrictEqual(log.ids(), ['m1']);
	});

	test('a prompt written after the trim survives the revert cleanup', () => {
		const log = new TranscriptLog();
		upsert(log, 'm1', 'user', 10);
		upsert(log, 'm2', 'assistant', 20);
		upsert(log, 'm3', 'user', 30);
		log.drainChanges();

		assert.strictEqual(log.trimFrom('m3'), true);
		log.beginPendingUserMessage('local-req-1', 'hi', 'req-1');

		assert.deepStrictEqual(log.ids(), ['m1', 'm2', 'local-req-1']);
	});
});
