import * as assert from 'assert';
import { TranscriptLog } from '../host/session/TranscriptLog';

/**
 * A prompt turn owns its terminal state. Individual assistant messages may
 * finish before the turn does (tool steps), so the host must not let their
 * headers close the turn or erase the settlement time.
 */
suite('TranscriptLog turn settlement', () => {
	test('an open turn keeps assistant rows streaming until settlement', () => {
		const log = new TranscriptLog();
		log.upsert({
			id: 'u1',
			role: 'user',
			turnID: 'turn-1',
			createdAt: 100,
			completedAt: 120,
			status: 'complete',
			parts: [{ id: 'u1p', type: 'text', text: 'hi' }],
		});
		log.beginTurn('turn-1');
		log.upsert({
			id: 'a1',
			role: 'assistant',
			turnID: 'turn-1',
			createdAt: 130,
			completedAt: 150,
			status: 'complete',
			parts: [{ id: 'a1p', type: 'text', text: 'first' }],
		});

		const open = log.get('a1');
		assert.strictEqual(open?.status, 'streaming');
		assert.strictEqual(open?.completedAt, 0);

		log.settleTurn('turn-1', 'complete', 200);

		const settled = log.get('a1');
		assert.strictEqual(settled?.status, 'complete');
		assert.strictEqual(settled?.completedAt, 200);
	});

	test('a late streaming header does not reopen a settled turn', () => {
		const log = new TranscriptLog();
		log.beginTurn('turn-1');
		log.upsert({
			id: 'a1',
			role: 'assistant',
			turnID: 'turn-1',
			createdAt: 130,
			completedAt: 0,
			status: 'streaming',
		});
		log.settleTurn('turn-1', 'complete', 200);

		log.upsert({
			id: 'a1',
			role: 'assistant',
			turnID: 'turn-1',
			status: 'streaming',
			completedAt: 0,
		});

		const settled = log.get('a1');
		assert.strictEqual(settled?.status, 'complete');
		assert.strictEqual(settled?.completedAt, 200);
	});

	test('a missing turn id settles the last streaming assistant row', () => {
		const log = new TranscriptLog();
		log.upsert({
			id: 'a1',
			role: 'assistant',
			turnID: 'turn-v1',
			createdAt: 100,
			completedAt: 0,
			status: 'streaming',
		});

		log.settleTurn(null, 'complete', 300);

		const settled = log.get('a1');
		assert.strictEqual(settled?.status, 'complete');
		assert.strictEqual(settled?.completedAt, 300);
	});
});
