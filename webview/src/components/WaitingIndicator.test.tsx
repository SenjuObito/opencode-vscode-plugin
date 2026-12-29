import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { WaitingIndicator } from './WaitingIndicator';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts?.time ? `${key}:${String(opts.time)}` : key,
  }),
}));

describe('WaitingIndicator', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T10:00:30.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders elapsed time immediately from startTime and ticks every second', () => {
    const startTime = Date.now() - 12_000;
    const { container } = render(<WaitingIndicator startTime={startTime} />);

    expect(container.querySelector('.waiting-elapsed')?.textContent).toBe('0:12');

    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(container.querySelector('.waiting-elapsed')?.textContent).toBe('0:15');
  });

  it('immediately syncs elapsed time when startTime changes without flashing 0:00', () => {
    const startA = Date.now() - 5_000;
    const startB = Date.now() - 75_000;
    const { container, rerender } = render(<WaitingIndicator startTime={startA} />);
    expect(container.querySelector('.waiting-elapsed')?.textContent).toBe('0:05');

    rerender(<WaitingIndicator startTime={startB} />);
    expect(container.querySelector('.waiting-elapsed')?.textContent).toBe('1:15');
  });

  it('hides elapsed time instead of fabricating a counter when startTime is missing', () => {
    const { container } = render(<WaitingIndicator />);
    expect(container.querySelector('.waiting-elapsed')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(container.querySelector('.waiting-elapsed')).toBeNull();
  });
});
