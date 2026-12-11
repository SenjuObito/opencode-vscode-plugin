import { beforeEach, describe, expect, it } from 'vitest';
import {
  ANNOUNCEMENTS,
  ANNOUNCEMENT_LOCALES,
  getActiveAnnouncements,
  getLastSeenChangelogVersion,
  getSeenAnnouncementIds,
  getUnseenAnnouncements,
  markAnnouncementsSeen,
  markChangelogSeen,
  resetChangelogState,
  shouldAutoOpenChangelog,
  type AnnouncementEntry,
  type AnnouncementText,
} from './announcements';

const today = new Date(2026, 11, 11); // 2026-12-11 local time

const text = (value: string): AnnouncementText =>
  Object.fromEntries(
    ANNOUNCEMENT_LOCALES.map((locale) => [locale, value]),
  ) as AnnouncementText;

const entries: AnnouncementEntry[] = [
  {
    id: 'old',
    title: text('旧公告'),
    content: text(''),
    endDate: '2026-01-01',
    priority: 10,
  },
  {
    id: 'active',
    title: text('当前公告'),
    content: text(''),
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    priority: 5,
  },
  {
    id: 'future',
    title: text('未来公告'),
    content: text(''),
    startDate: '2027-01-01',
    priority: 50,
  },
  {
    id: 'high',
    title: text('置顶公告'),
    content: text(''),
    priority: 100,
  },
];

describe('announcements', () => {
  beforeEach(() => {
    resetChangelogState();
  });

  it('keeps only announcements inside their inclusive date window', () => {
    const active = getActiveAnnouncements(entries, today).map((entry) => entry.id);
    expect(active).toEqual(['high', 'active']);
    expect(active).not.toContain('old');
    expect(active).not.toContain('future');
  });

  it('orders by priority and keeps configured order for ties', () => {
    const tied: AnnouncementEntry[] = [
      { ...entries[3], id: 'first', priority: 1 },
      { ...entries[3], id: 'second', priority: 1 },
    ];
    expect(getActiveAnnouncements(tied, today).map((entry) => entry.id)).toEqual(['first', 'second']);
  });

  it('dismisses announcements once by id', () => {
    markAnnouncementsSeen(['active']);
    expect(getSeenAnnouncementIds()).toContain('active');
    expect(getUnseenAnnouncements(entries, today).map((entry) => entry.id)).toEqual(['high']);

    markAnnouncementsSeen(['active', 'high']);
    expect(getSeenAnnouncementIds()).toEqual(['active', 'high']);
    expect(getUnseenAnnouncements(entries, today)).toHaveLength(0);
  });

  it('auto-opens when the version changed or an unseen announcement exists', () => {
    expect(shouldAutoOpenChangelog('2.0.0', today)).toBe(true);

    markChangelogSeen('2.0.0');
    expect(getLastSeenChangelogVersion()).toBe('2.0.0');
    // The version is seen, but the shipped announcement is still unread.
    expect(shouldAutoOpenChangelog('2.0.0', today)).toBe(true);

    markChangelogSeen('2.0.0', ANNOUNCEMENTS.map((announcement) => announcement.id));
    expect(shouldAutoOpenChangelog('2.0.0', today)).toBe(false);
    expect(shouldAutoOpenChangelog('2.0.1', today)).toBe(true);
  });

  it('ships every announcement text in all supported locales', () => {
    for (const announcement of ANNOUNCEMENTS) {
      for (const locale of ANNOUNCEMENT_LOCALES) {
        expect(announcement.title[locale].trim()).not.toBe('');
        expect(announcement.content[locale].trim()).not.toBe('');
        for (const action of announcement.actions ?? []) {
          expect(action.label[locale].trim()).not.toBe('');
          if (action.kind === 'external') {
            expect(action.url).toBeTruthy();
          }
        }
      }
    }
  });

  it('tolerates corrupt seen-id storage', () => {
    window.localStorage.setItem('opencode.announcements.seenIds', '{not json');
    expect(getSeenAnnouncementIds()).toEqual([]);
  });
});
