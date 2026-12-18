import * as assert from 'assert';
import { TranscriptLog } from '../host/session/TranscriptLog';

/**
 * A compaction row's lifecycle comes from opencode
 * (`Session.Message.Compaction.status`), never from `time.completed`.
 * opencode's compaction messages only carry `time.created`, so the old
 * timing-based inference turned every completed history summary into a
 * permanent "running" card after a reload.
 */
suite('TranscriptLog compaction history status', () => {
	function logWith(entry: Record<string, unknown>): TranscriptLog {
		const log = new TranscriptLog();
		log.resetFromEngineEntries([entry], false);
		return log;
	}

	test('a completed compaction without time.completed stays completed', () => {
		const log = logWith({
			info: {
				id: 'msg_compaction_completed',
				role: 'compaction',
				type: 'compaction',
				status: 'completed',
				reason: 'manual',
				summary: 'summary text',
				time: { created: 1000 },
			},
			parts: [{ id: 'p1', type: 'text', text: 'summary text' }],
		});

		const record = log.get('msg_compaction_completed');
		assert.strictEqual(record?.status, 'complete');
		assert.strictEqual(record?.compaction?.status, 'completed');
		assert.strictEqual(record?.compaction?.reason, 'manual');
		assert.strictEqual(record?.summary, true);
	});

	test('a running compaction keeps the engine running state', () => {
		const log = logWith({
			info: {
				id: 'msg_compaction_running',
				role: 'compaction',
				type: 'compaction',
				status: 'running',
				reason: 'auto',
				summary: '',
				time: { created: 2000 },
			},
			parts: [],
		});

		const record = log.get('msg_compaction_running');
		assert.strictEqual(record?.status, 'streaming');
		assert.strictEqual(record?.compaction?.status, 'running');
		assert.strictEqual(record?.compaction?.reason, 'auto');
	});

	test('a failed compaction keeps its engine status and error', () => {
		const log = logWith({
			info: {
				id: 'msg_compaction_failed',
				role: 'compaction',
				type: 'compaction',
				status: 'failed',
				reason: 'auto',
				error: { type: 'compaction.unavailable', message: 'Nothing to compact yet' },
				time: { created: 3000 },
			},
			parts: [],
		});

		const record = log.get('msg_compaction_failed');
		assert.strictEqual(record?.status, 'error');
		assert.strictEqual(record?.compaction?.status, 'failed');
		assert.strictEqual(record?.compaction?.error, 'Nothing to compact yet');
	});

	test('a v1 persisted summary without an engine status is a finished history row', () => {
		const log = logWith({
			info: {
				id: 'msg_v1_compaction',
				role: 'assistant',
				isCompactSummary: true,
				mode: 'compaction',
				agent: 'compaction',
				compactionReason: 'manual',
				time: { created: 4000 },
			},
			parts: [{ id: 'p1', type: 'text', text: 'v1 summary' }],
		});

		const record = log.get('msg_v1_compaction');
		assert.strictEqual(record?.role, 'assistant');
		assert.strictEqual(record?.status, 'complete');
		assert.strictEqual(record?.compaction?.status, undefined);
		assert.strictEqual(record?.compaction?.reason, 'manual');
	});
});
