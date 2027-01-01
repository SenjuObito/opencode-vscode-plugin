import type { ChangelogEntry } from './changelog';
import type { SponsorEntry } from './sponsors';

export const VIP_SPONSOR_AMOUNT_THRESHOLD = 100;

export interface LatestReleaseInfo {
  version: string;
  date: string;
}

export interface SponsorGroups {
  /** Sponsors on or after the cutoff release date (`date >= cutoffDate`). */
  spotlight: SponsorEntry[];
  /** Sponsors before the cutoff release date or without a recorded date. */
  legacy: SponsorEntry[];
}

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #f59e0b, #ea580c)',
  'linear-gradient(135deg, #a855f7, #ec4899)',
  'linear-gradient(135deg, #38bdf8, #8b5cf6)',
  'linear-gradient(135deg, #f59e0b, #e11d48)',
  'linear-gradient(135deg, #fbbf24, #9333ea)',
  'linear-gradient(135deg, #10b981, #06b6d4)',
];

/**
 * Find the most recent release that carries a valid `YYYY-MM-DD` date.
 * Used as the inclusive cutoff for the "Starlight Guardians" spotlight.
 */
export function getLatestReleaseInfo(entries: ChangelogEntry[]): LatestReleaseInfo | null {
  let latest: LatestReleaseInfo | null = null;

  for (const entry of entries) {
    if (!entry.date || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
      continue;
    }
    if (!latest || entry.date > latest.date) {
      latest = {
        version: entry.version || '',
        date: entry.date,
      };
    }
  }

  return latest;
}

/**
 * Split sponsors into spotlight (`date >= cutoffDate`) and legacy groups.
 * When no cutoff date is available, all sponsors go to `legacy`.
 */
export function splitSponsorsByRelease(
  sponsors: SponsorEntry[],
  cutoffDate: string | null,
): SponsorGroups {
  const spotlight: SponsorEntry[] = [];
  const legacy: SponsorEntry[] = [];

  for (const sponsor of sponsors) {
    if (cutoffDate && sponsor.date && sponsor.date >= cutoffDate) {
      spotlight.push(sponsor);
    } else {
      legacy.push(sponsor);
    }
  }

  spotlight.sort(
    (a, b) =>
      (b.date ?? '').localeCompare(a.date ?? '')
      || b.amount - a.amount
      || a.order - b.order,
  );

  legacy.sort(
    (a, b) =>
      (b.date ?? '').localeCompare(a.date ?? '')
      || b.amount - a.amount
      || a.order - b.order,
  );

  return { spotlight, legacy };
}

export function isVipSponsor(sponsor: SponsorEntry): boolean {
  return sponsor.amount >= VIP_SPONSOR_AMOUNT_THRESHOLD;
}

/**
 * Return the first visible character of a masked sponsor name (skipping `*`).
 */
export function getSponsorInitial(name: string): string {
  const cleaned = name.replace(/\*/g, '').trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() : '★';
}

export function getSponsorGradient(order: number): string {
  const index = Math.abs(order - 1) % AVATAR_GRADIENTS.length;
  return AVATAR_GRADIENTS[index];
}

export function formatSponsorNumber(order: number): string {
  return `NO. ${String(order).padStart(3, '0')}`;
}
