import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MessageAnchorRail } from './MessageAnchorRail';
import type { ClaudeMessage } from '../types';

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];
  readonly callback: IntersectionObserverCallback;
  targets: Element[] = [];

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    MockIntersectionObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.targets.push(target);
  }

  unobserve(): void {}

  disconnect(): void {
    this.targets = [];
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

const userMessage = (content: string): ClaudeMessage => ({
  type: 'user',
  content,
  timestamp: '2026-01-01T00:00:00.000Z',
} as unknown as ClaudeMessage);

const assistantMessage = (content: string): ClaudeMessage => ({
  type: 'assistant',
  content,
  timestamp: '2026-01-01T00:00:01.000Z',
} as unknown as ClaudeMessage);

beforeEach(() => {
  MockIntersectionObserver.instances = [];
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MessageAnchorRail rendering', () => {
  it('keeps one observer when the parent rebuilds the message arrays', () => {
    const container = document.createElement('div');
    const node = document.createElement('div');
    node.dataset.messageAnchorId = 'k0';
    const containerRef = { current: container };
    const messageNodeMap = { current: new Map([['k0', node]]) };

    const element = (content: string) => createElement(MessageAnchorRail, {
      messages: [userMessage(content), assistantMessage('reply')],
      messageKeys: ['k0', 'k1'],
      collapsedCount: 0,
      containerRef,
      messageNodeMap,
    });

    const { rerender } = render(element('a'));
    for (let index = 0; index < 20; index += 1) {
      rerender(element(`message-${index}`));
    }

    // The anchor ids are unchanged, so the observer must not be rebuilt on
    // every new transcript array (the previous effect depended on `anchors`).
    expect(MockIntersectionObserver.instances).toHaveLength(1);
  });
});
