import './mockVscode';
import * as assert from 'assert';
import { ChatWindow } from '../host/window/ChatWindow';
import { TabId } from '../host/tab/TabId';
import { SessionState } from '../host/session/SessionState';
import { SessionCallbackAdapter } from '../host/session/SessionCallbackAdapter';
import { TranscriptLog } from '../host/session/TranscriptLog';
import type { OpenCodeSession } from '../host/session/OpenCodeSession';
import type { TabEvent } from '../host/tab/TabEvent';

function makeWindow(session: OpenCodeSession): ChatWindow {
	return new ChatWindow({
		settings: {} as never,
		daemon: {} as never,
		fileOps: {} as never,
		fallbackWorkingDirectoryResolver: () => '/mock/workspace',
		createSession: () => session,
	});
}

suite('transcript replay', () => {
	test('replayTab republishes the full record document after clearing the view', () => {
		const log = new TranscriptLog();
		log.beginPendingUserMessage('local-1', 'hello');
		const state = new SessionState();
		const adapter = new SessionCallbackAdapter({
			jsTarget: { callJavaScript: () => {} },
			model: () => state.getModel(),
			windowBaseIndex: () => state.getWindowBaseIndex(),
		});
		const session = {
			state,
			getState: () => state,
			getAdapter: () => adapter,
			getTranscriptLog: () => log,
			getEngineEpoch: () => 'engine-1',
		} as unknown as OpenCodeSession;

		const chatWindow = makeWindow(session);
		const record = chatWindow.registry.create(TabId.of('tab-replay'), '/mock/workspace');
		chatWindow.registry.bind(
			record.getTabId(),
			'ses_replay',
			session,
			adapter,
			adapter.getCoalescer(),
		);

		const events: TabEvent[] = [];
		(record as unknown as { getEventSink: () => (event: TabEvent) => void }).getEventSink =
			() => (event: TabEvent) => { events.push(event); };

		chatWindow.replayTab(record);

		const open = events.find((event) => event.type === 'transcript.open');
		assert.ok(open, 'replay must publish transcript.open');
		const payload = open.payload as { records?: Array<{ parts?: Array<{ text?: string }> }> };
		assert.equal(payload.records?.length, 1);
		assert.equal(payload.records?.[0]?.parts?.[0]?.text, 'hello');
	});
});
