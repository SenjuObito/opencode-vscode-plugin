import './mockVscode';
import * as assert from 'assert';
import { StreamMessageCoalescer } from '../host/session/StreamMessageCoalescer';
import { TranscriptLog } from '../host/session/TranscriptLog';
import type { TabEvent } from '../host/tab/TabEvent';
import type { TabStreamRef } from '../host/session/TabStreamRef';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function makeCoalescer(events: TabEvent[]): StreamMessageCoalescer {
	return new StreamMessageCoalescer(
		{
			callUpdateMessages: () => {},
			callHeartbeat: () => {},
			isDisposed: () => false,
			pushUsageUpdate: () => {},
		},
		(event) => events.push(event),
	);
}

function refOf(tabId: string, sessionId: string, ledger: TranscriptLog): TabStreamRef {
	return { tabId, sessionId, engineEpoch: 'engine-1', tabEpoch: 7, ledger };
}

suite('Tab stream ref', () => {
	test('a publish keeps the tab it was requested for', async () => {
		const events: TabEvent[] = [];
		const coalescer = makeCoalescer(events);
		const ledgerA = new TranscriptLog();
		ledgerA.upsertUserMessage('m-a', 'hi');
		coalescer.setRef(refOf('tab-a', 'ses_a', ledgerA));

		coalescer.requestTranscriptPublish();
		// A rebind lands before the throttled publish runs. The frame must still
		// belong to tab A: address, session and ledger are captured together.
		const ledgerB = new TranscriptLog();
		ledgerB.upsertUserMessage('m-b', 'other');
		coalescer.setRef(refOf('tab-b', 'ses_b', ledgerB));

		await wait(120);

		const open = events.find((event) => event.type === 'transcript.open');
		assert.ok(open, 'transcript.open was not published');
		assert.strictEqual(open!.tabId, 'tab-a');
		assert.strictEqual(open!.sessionId, 'ses_a');
		assert.strictEqual(open!.payload.engineEpoch, 'engine-1');
		assert.strictEqual(open!.payload.tabEpoch, 7);
		const records = open!.payload.records as Array<{ id?: string }>;
		assert.deepStrictEqual(records.map((record) => record.id), ['m-a']);
		coalescer.dispose();
	});

	test('open and stage read the same incarnation', async () => {
		const events: TabEvent[] = [];
		const coalescer = makeCoalescer(events);
		const ledger = new TranscriptLog();
		coalescer.setRef(refOf('tab-a', 'ses_a', ledger));

		coalescer.requestTranscriptPublish();
		await wait(120);

		const open = events.find((event) => event.type === 'transcript.open');
		assert.ok(open, 'the first publish is a full copy');
		assert.strictEqual(open!.payload.tabEpoch, 7);

		events.length = 0;
		ledger.upsertUserMessage('m-2', 'next');
		coalescer.requestTranscriptPublish();
		await wait(120);

		const stage = events.find((event) => event.type === 'transcript.stage');
		assert.ok(stage, 'a follow-up publish is a stage');
		assert.strictEqual(stage!.tabId, 'tab-a');
		assert.strictEqual(stage!.sessionId, 'ses_a');
		assert.strictEqual(stage!.payload.tabEpoch, 7);
		assert.strictEqual(stage!.payload.engineEpoch, 'engine-1');
		coalescer.dispose();
	});
});
