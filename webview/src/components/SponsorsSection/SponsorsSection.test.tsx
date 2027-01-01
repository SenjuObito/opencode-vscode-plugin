import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChangelogEntry } from '../../version/changelog';
import SponsorsSection from './SponsorsSection';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: string | Record<string, unknown>) => {
      if (typeof options === 'string') return options;
      if (options && typeof options.defaultValue === 'string') {
        return options.defaultValue.replace(/\{\{(\w+)\}\}/g, (_, k) => String(options[k] ?? ''));
      }
      return key;
    },
  }),
}));

const entries: ChangelogEntry[] = [
  { version: '2.1.4', date: '2026-12-30', content: { en: '', zh: '' } },
];

describe('SponsorsSection', () => {
  it('renders spotlight and legacy sections without obsolete sync copy or cheer buttons', () => {
    const onCelebrate = vi.fn();
    render(<SponsorsSection entries={entries} onCelebrate={onCelebrate} />);

    expect(screen.getByText('Starlight Guardians')).toBeTruthy();
    expect(screen.getByText('9*')).toBeTruthy();
    expect(screen.getByText('*曦')).toBeTruthy();
    expect(screen.getByText('我不是假老练')).toBeTruthy();
    expect(screen.queryByText(/SPONSORS\.md/)).toBeNull();
  });

  it('opens the honor plaque on card click, triggers fireworks, and closes on Escape', () => {
    const onCelebrate = vi.fn();
    const onPlaqueOpenChange = vi.fn();
    render(
      <SponsorsSection
        entries={entries}
        onCelebrate={onCelebrate}
        onPlaqueOpenChange={onPlaqueOpenChange}
      />,
    );

    fireEvent.click(screen.getByText('9*'));

    expect(onCelebrate).toHaveBeenCalledTimes(1);
    expect(onPlaqueOpenChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onPlaqueOpenChange).toHaveBeenCalledWith(false);
  });

  it('falls back to bundled CHANGELOG_DATA when runtime entries are empty', () => {
    render(<SponsorsSection entries={[]} onCelebrate={vi.fn()} />);

    expect(screen.getByText('Starlight Guardians')).toBeTruthy();
    expect(screen.getByText('Since v2.0.1 (2026-11-02)')).toBeTruthy();
    expect(screen.getByText('2 lit the spark')).toBeTruthy();
  });

  it('uses the previous release date from GitHub release entries when available', () => {
    render(
      <SponsorsSection
        entries={[
          { version: '2.1.5', date: '2027-01-01', content: { en: '', zh: '' } },
          { version: '2.1.4', date: '2026-12-30', content: { en: '', zh: '' } },
        ]}
        onCelebrate={vi.fn()}
      />,
    );

    expect(screen.getByText('Since v2.1.4 (2026-12-30)')).toBeTruthy();
    expect(screen.getByText('2 lit the spark')).toBeTruthy();
  });
});
