import { describe, expect, it } from 'vitest';
import type { ChangelogEntry } from './changelog';
import type { SponsorEntry } from './sponsors';
import {
  formatSponsorNumber,
  getLatestReleaseInfo,
  getPreviousReleaseInfo,
  getSponsorInitial,
  isVipSponsor,
  splitSponsorsByRelease,
} from './sponsorUtils';

const sampleSponsors: SponsorEntry[] = [
  { id: 's1', order: 1, name: '我不是假老练', amount: 18.8, amountLabel: '￥18.80', date: null },
  { id: 's2', order: 2, name: '**笙', amount: 20, amountLabel: '￥20', date: '2026-09-17' },
  { id: 's3', order: 3, name: '**强', amount: 20, amountLabel: '￥20', date: '2026-09-22' },
  { id: 's4', order: 4, name: '9*', amount: 130, amountLabel: '￥130', date: '2026-12-30' },
  { id: 's5', order: 5, name: '*曦', amount: 100, amountLabel: '￥100', date: '2026-12-31' },
];

const sampleEntries: ChangelogEntry[] = [
  { version: '2.0.1', date: '2026-11-02', content: { en: '', zh: '' } },
  { version: '2.1.4', date: '2026-12-30', content: { en: '', zh: '' } },
  { version: 'draft', date: '', content: { en: '', zh: '' } },
];

describe('sponsorUtils', () => {
  it('picks the latest valid YYYY-MM-DD release entry', () => {
    expect(getLatestReleaseInfo(sampleEntries)).toEqual({
      version: '2.1.4',
      date: '2026-12-30',
    });
    expect(getLatestReleaseInfo([])).toBeNull();
  });

  it('picks the previous release entry before the current latest release', () => {
    expect(
      getPreviousReleaseInfo([
        { version: '2.1.5', date: '2027-01-01', content: { en: '', zh: '' } },
        ...sampleEntries,
      ]),
    ).toEqual({
      version: '2.1.4',
      date: '2026-12-30',
    });

    expect(
      getPreviousReleaseInfo([{ version: '2.1.4', date: '2026-12-30', content: { en: '', zh: '' } }]),
    ).toEqual({
      version: '2.1.4',
      date: '2026-12-30',
    });

    expect(getPreviousReleaseInfo([])).toBeNull();
  });

  it('includes sponsors on or after the cutoff date in spotlight and puts earlier/undated in legacy', () => {
    const { spotlight, legacy } = splitSponsorsByRelease(sampleSponsors, '2026-12-30');

    expect(spotlight.map((s) => s.name)).toEqual(['*曦', '9*']);
    expect(legacy.map((s) => s.name)).toEqual(['**强', '**笙', '我不是假老练']);
  });

  it('puts all sponsors in legacy when cutoff date is null', () => {
    const { spotlight, legacy } = splitSponsorsByRelease(sampleSponsors, null);

    expect(spotlight).toHaveLength(0);
    expect(legacy).toHaveLength(sampleSponsors.length);
  });

  it('identifies VIP sponsors, initials, and formatted numbers', () => {
    expect(isVipSponsor(sampleSponsors[3])).toBe(true);
    expect(isVipSponsor(sampleSponsors[4])).toBe(true);
    expect(isVipSponsor(sampleSponsors[2])).toBe(false);

    expect(getSponsorInitial('**笙')).toBe('笙');
    expect(getSponsorInitial('9*')).toBe('9');
    expect(getSponsorInitial('***')).toBe('★');

    expect(formatSponsorNumber(1)).toBe('NO. 001');
    expect(formatSponsorNumber(12)).toBe('NO. 012');
  });
});
