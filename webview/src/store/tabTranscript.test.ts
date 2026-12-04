import { describe, expect, it } from 'vitest';
import { TabTranscript } from './tabTranscript';
import type { ClaudeMessage } from '../types';

const user = (content: string, uuid?: string): ClaudeMessage => ({
  type: 'user',
  content,
  timestamp: '2026-01-01T00:00:00.000Z',
  ...(uuid ? { raw: { uuid } } : {}),
} as unknown as ClaudeMessage);

const assistant = (content: string, uuid?: string): ClaudeMessage => ({
  type: 'assistant',
  content,
  timestamp: '2026-01-01T00:00:01.000Z',
  ...(uuid ? { raw: { uuid } } : {}),
} as unknown as ClaudeMessage);

const contents = (list: ClaudeMessage[]): string[] => list.map((message) => message.content ?? '');

describe('TabTranscript', () => {
  it('keeps the order of a snapshot', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('a'), assistant('b')]);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'b']);
    expect(transcript.size()).toBe(2);
  });

  it('returns the same snapshot reference until something changes', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('a')]);

    expect(transcript.getSnapshot()).toBe(transcript.getSnapshot());

    transcript.applySnapshot([user('a'), assistant('b')]);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'b']);
  });

  it('prepends an older page in front of an empty transcript', () => {
    // Regression: an empty store used to mean "nothing to prepend in front of",
    // and the page replaced the whole conversation.
    const transcript = new TabTranscript();
    transcript.prependPage([user('a'), assistant('b')], 0);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'b']);
    expect(transcript.pagedCount()).toBe(2);
  });

  it('prepends an older page in front of the transcript', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('c', 'u3'), assistant('d', 'u4')]);

    transcript.prependPage([user('a', 'u1'), assistant('b', 'u2')]);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'b', 'c', 'd']);
    expect(transcript.size()).toBe(4);
  });

  it('keeps the older page when a snapshot for the current window arrives', () => {
    // This is the observed bug: the page is visible, then the host's next
    // snapshot (which only covers the current window) wipes it.
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('c', 'u3'), assistant('d', 'u4')]);
    transcript.prependPage([user('a', 'u1'), assistant('b', 'u2')]);

    transcript.applySnapshot([user('c', 'u3'), assistant('d', 'u4')]);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps the old window head that slid out of the newest snapshot', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('a', 'u1'), assistant('b', 'u2')], 0);

    // The host's window advanced by two records: its snapshot no longer
    // carries `a`/`b`, but the user has already read them.
    transcript.applySnapshot([user('c', 'u3'), assistant('d', 'u4')], 2);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'b', 'c', 'd']);
    expect(transcript.baseIndex()).toBe(2);
    expect(transcript.pagedCount()).toBe(2);
  });

  it('does not duplicate the page when it is delivered again', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('c', 'u3')]);
    transcript.prependPage([user('a', 'u1'), user('c', 'u3')]);
    transcript.prependPage([user('a', 'u1'), user('c', 'u3')]);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'c']);
  });

  it('skips the overlap between a page and the transcript', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('c', 'u3'), assistant('d', 'u4')]);

    transcript.prependPage([user('a', 'u1'), user('c', 'u3')]);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'c', 'd']);
    expect(transcript.size()).toBe(3);
  });

  it('leaves the transcript untouched for an empty page', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('a', 'u1')]);
    const before = transcript.getSnapshot();

    transcript.prependPage([]);

    expect(transcript.getSnapshot()).toBe(before);
  });

  it('records the window start the page belongs to', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('c', 'u3')], 10);
    transcript.prependPage([user('a', 'u1')], 8);

    expect(transcript.baseIndex()).toBe(10);
    expect(transcript.windowStart()).toBe(8);
  });




  it('removes messages by provider id', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('a', 'u1'), assistant('b', 'u2')]);

    transcript.removeByIds(['u1']);

    expect(contents(transcript.getSnapshot())).toEqual(['b']);
  });

  it('truncates at an index for a revert', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('a', 'u1'), assistant('b', 'u2'), user('c', 'u3')]);

    transcript.truncateAt(2);

    expect(contents(transcript.getSnapshot())).toEqual(['a', 'b']);
  });

  it('clears everything', () => {
    const transcript = new TabTranscript();
    transcript.applySnapshot([user('a')]);
    transcript.addLocal('local-1', user('pending'));

    transcript.clear();

    expect(transcript.getSnapshot()).toEqual([]);
    expect(transcript.size()).toBe(0);
  });

  describe('optimistic bubbles', () => {
    it('survives a snapshot that predates the send', () => {
      const transcript = new TabTranscript();
      transcript.applySnapshot([user('a', 'u1')]);

      transcript.addLocal('local-1', user('new prompt'));
      transcript.applySnapshot([user('a', 'u1')]);

      expect(contents(transcript.getSnapshot())).toEqual(['a', 'new prompt']);
    });

    it('is dropped once the host echoes it', () => {
      const transcript = new TabTranscript();
      transcript.applySnapshot([user('a', 'u1')]);
      transcript.addLocal('local-1', user('new prompt'));

      transcript.applySnapshot([user('a', 'u1'), user('new prompt')]);

      expect(contents(transcript.getSnapshot())).toEqual(['a', 'new prompt']);
      expect(transcript.size()).toBe(2);
    });

    it('takes the provider id the host assigns', () => {
      const transcript = new TabTranscript();
      transcript.addLocal('local-1', user('new prompt'));

      transcript.assignProviderId('new prompt', 'u2');

      expect(transcript.getSnapshot()[0].raw).toMatchObject({ uuid: 'u2' });
    });
  });

});

