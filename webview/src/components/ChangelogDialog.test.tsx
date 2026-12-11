import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChangelogDialog from './ChangelogDialog';
import type { ChangelogEntry } from '../version/changelog';
import {
  ANNOUNCEMENT_LOCALES,
  type AnnouncementEntry,
  type AnnouncementText,
} from '../version/announcements';
import { openBrowser } from '../utils/bridge';

vi.mock('../utils/bridge', () => ({
  openBrowser: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options?.defaultValue ?? key,
    i18n: { language: 'zh' },
  }),
}));

const entry: ChangelogEntry = {
  version: '1.2.0',
  date: '2026-09-01',
  content: { en: '## Features\n- A', zh: '## 新功能\n- 甲' },
};

const text = (value: string): AnnouncementText =>
  Object.fromEntries(
    ANNOUNCEMENT_LOCALES.map((locale) => [locale, value]),
  ) as AnnouncementText;

describe('ChangelogDialog empty / out-of-range entries', () => {
  // React logs render errors to console.error; keep the run readable.
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('renders an empty state instead of throwing when entries is empty', () => {
    // Regression: GitHub repo with no releases -> entries === [] used to reach
    // `resolveContent(undefined)` and throw during render, killing the webview.
    expect(() =>
      render(<ChangelogDialog isOpen onClose={() => {}} entries={[]} />),
    ).not.toThrow();
    expect(screen.getByText('changelog.empty')).toBeTruthy();
  });

  it('renders an empty state while loading with no entries yet', () => {
    expect(() =>
      render(<ChangelogDialog isOpen onClose={() => {}} entries={[]} loading />),
    ).not.toThrow();
  });

  it('clamps currentPage when entries shrink below the active page', () => {
    // Regression: switching from a long bundled changelog to a short releases
    // list left currentPage out of range -> entry === undefined -> crash.
    const { rerender } = render(
      <ChangelogDialog isOpen onClose={() => {}} entries={[entry, entry, entry]} initialPage={2} />,
    );
    expect(screen.getByText('v1.2.0')).toBeTruthy();

    expect(() =>
      rerender(<ChangelogDialog isOpen onClose={() => {}} entries={[entry]} initialPage={2} />),
    ).not.toThrow();
    expect(screen.getByText('v1.2.0')).toBeTruthy();
  });

  it('does not render version/date when the resolved entry is missing', () => {
    render(<ChangelogDialog isOpen onClose={() => {}} entries={[]} />);
    expect(screen.queryByText('v1.2.0')).toBeNull();
  });

  it('still renders content for a normal entry', () => {
    render(<ChangelogDialog isOpen onClose={() => {}} entries={[entry]} />);
    expect(screen.getByText('v1.2.0')).toBeTruthy();
    expect(screen.getByText('2026-09-01')).toBeTruthy();
  });
});

describe('ChangelogDialog announcements and star banner', () => {
  const announcement: AnnouncementEntry = {
    id: 'welcome',
    title: text('欢迎'),
    content: text('- 项目已开源'),
    actions: [
      {
        kind: 'external',
        url: 'https://example.com/announcement',
        label: text('了解详情'),
      },
      { kind: 'support', label: text('赞赏一杯奶茶') },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows announcements on the first page and release notes on the second', () => {
    render(
      <ChangelogDialog
        isOpen
        onClose={() => {}}
        entries={[entry]}
        announcements={[announcement]}
        onOpenSupportPage={vi.fn()}
      />,
    );

    // Page 0 is the announcement page: the release notes must not be visible.
    expect(screen.getByText('欢迎')).toBeTruthy();
    expect(screen.getByText('项目已开源')).toBeTruthy();
    expect(screen.queryByText('v1.2.0')).toBeNull();

    fireEvent.click(screen.getByLabelText('Next version'));

    expect(screen.queryByText('欢迎')).toBeNull();
    expect(screen.getByText('v1.2.0')).toBeTruthy();
    expect(screen.getByText('2026-09-01')).toBeTruthy();
  });

  it('opens an external announcement action through the bridge', () => {
    render(
      <ChangelogDialog
        isOpen
        onClose={() => {}}
        entries={[entry]}
        announcements={[announcement]}
        onOpenSupportPage={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText('了解详情'));
    expect(openBrowser).toHaveBeenCalledWith('https://example.com/announcement');
  });

  it('opens the support page for a support action', () => {
    const onOpenSupportPage = vi.fn();
    render(
      <ChangelogDialog
        isOpen
        onClose={() => {}}
        entries={[entry]}
        announcements={[announcement]}
        onOpenSupportPage={onOpenSupportPage}
      />,
    );

    fireEvent.click(screen.getByText('赞赏一杯奶茶'));
    expect(onOpenSupportPage).toHaveBeenCalledTimes(1);
    expect(openBrowser).not.toHaveBeenCalled();
  });

  it('hides the support action when no support page handler is provided', () => {
    render(
      <ChangelogDialog
        isOpen
        onClose={() => {}}
        entries={[entry]}
        announcements={[announcement]}
      />,
    );

    expect(screen.queryByText('赞赏一杯奶茶')).toBeNull();
    expect(screen.getByText('了解详情')).toBeTruthy();
  });
});
