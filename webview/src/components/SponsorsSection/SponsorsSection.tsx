import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CHANGELOG_DATA, type ChangelogEntry } from '../../version/changelog';
import type { SponsorEntry } from '../../version/sponsors';
import { requestSponsors, useSponsors } from '../../version/sponsorsStore';
import {
  getPreviousReleaseInfo,
  getSponsorGradient,
  getSponsorInitial,
  isVipSponsor,
  splitSponsorsByRelease,
} from '../../version/sponsorUtils';
import StarfieldCanvas from './StarfieldCanvas';
import SponsorPlaqueModal from './SponsorPlaqueModal';

interface SponsorsSectionProps {
  entries: ChangelogEntry[];
  onCelebrate: (x: number, y: number, count?: number) => void;
  onPlaqueOpenChange?: (open: boolean) => void;
}

/**
 * Renders the Starlight Guardians spotlight (sponsors on or after the latest
 * release date) and the bottom Eternal Starfield wall (all earlier/undated sponsors).
 */
const SponsorsSection = ({
  entries,
  onCelebrate,
  onPlaqueOpenChange,
}: SponsorsSectionProps) => {
  const { t } = useTranslation();
  const [selectedSponsor, setSelectedSponsor] = useState<SponsorEntry | null>(null);
  const { sponsors, source } = useSponsors();

  useEffect(() => {
    requestSponsors();
  }, []);

  const latestRelease = useMemo(
    () => getPreviousReleaseInfo(entries) ?? getPreviousReleaseInfo(CHANGELOG_DATA),
    [entries],
  );
  const { spotlight, legacy } = useMemo(
    () => splitSponsorsByRelease(sponsors, latestRelease?.date ?? null),
    [sponsors, latestRelease],
  );

  if (source === 'idle' || sponsors.length === 0) {
    return null;
  }

  const openPlaque = (sponsor: SponsorEntry, clientX: number, clientY: number) => {
    onCelebrate(clientX, clientY, 54);
    setSelectedSponsor(sponsor);
    onPlaqueOpenChange?.(true);
  };

  const closePlaque = () => {
    setSelectedSponsor(null);
    onPlaqueOpenChange?.(false);
  };

  const getTierLabel = (sponsor: SponsorEntry) => {
    if (isVipSponsor(sponsor)) return t('sponsors.tierVip', 'Crowned Sponsor');
    if (sponsor.amount >= 50) return t('sponsors.tierDeluxe', 'Deluxe Tea Bucket');
    return t('sponsors.tierRegular', 'Warm Milk Tea ×1');
  };

  const intervalText = latestRelease
    ? latestRelease.version
      ? t('sponsors.sinceReleaseWithVersion', {
        defaultValue: 'Since v{{version}} ({{date}})',
        version: latestRelease.version,
        date: latestRelease.date,
      })
      : t('sponsors.sinceReleaseDateOnly', {
        defaultValue: 'Since {{date}}',
        date: latestRelease.date,
      })
    : t('sponsors.allTimeTitle', 'All-Time Starfield');

  return (
    <section className="sponsors-section" aria-label={t('sponsors.spotlightHeading', 'Starlight Guardians')}>
      {/* Current release spotlight */}
      <div className="sponsors-aurora-frame">
        <div className="sponsors-aurora-inner sponsors-shimmer-card">
          <StarfieldCanvas />

          <div className="sponsors-spotlight-header">
            <div className="sponsors-spotlight-title-wrap">
              <span className="sponsors-crown-badge" aria-hidden="true">👑</span>
              <div className="sponsors-spotlight-titles">
                <div className="sponsors-spotlight-heading">
                  {spotlight.length > 0
                    ? t('sponsors.spotlightHeading', 'Starlight Guardians')
                    : t('sponsors.spotlightEmptyHeading', 'Starlight Seat Awaits')}
                </div>
                <div className="sponsors-spotlight-interval">{intervalText}</div>
              </div>
            </div>
            <span className="sponsors-count-pill">
              {spotlight.length > 0
                ? t('sponsors.spotlightCount', {
                  defaultValue: '{{count}} lit the spark',
                  count: spotlight.length,
                })
                : t('sponsors.awaitingFirst', 'Awaiting first star')}
            </span>
          </div>

          <p className="sponsors-spotlight-poem">
            {spotlight.length > 0
              ? t(
                'sponsors.spotlightPoem',
                'Since the latest release, these radiant supporters lit up this starfield. Thank you for your generosity!',
              )
              : t(
                'sponsors.spotlightEmptyPoem',
                'Every bit of support in this cycle will shine right here on the next announcement.',
              )}
          </p>

          <div className="sponsors-spotlight-list">
            {spotlight.length > 0 ? (
              spotlight.map((sponsor, idx) => {
                const isVip = isVipSponsor(sponsor);
                return (
                  <button
                    key={sponsor.id}
                    type="button"
                    className={`sponsors-card${isVip ? ' is-vip' : ''}`}
                    style={{ animationDelay: `${idx * 70}ms` }}
                    onClick={(e) => openPlaque(sponsor, e.clientX, e.clientY)}
                  >
                    <div className="sponsors-card-main">
                      <div className="sponsors-avatar-wrap">
                        <div
                          className={`sponsors-avatar${isVip ? ' is-vip' : ''}`}
                          style={{ background: getSponsorGradient(sponsor.order) }}
                        >
                          {getSponsorInitial(sponsor.name)}
                        </div>
                        <span className={`sponsors-avatar-mark${isVip ? ' is-vip' : ''}`} aria-hidden="true">
                          {isVip ? '👑' : '✦'}
                        </span>
                      </div>
                      <div className="sponsors-card-info">
                        <div className="sponsors-card-name-row">
                          <span className="sponsors-card-name">{sponsor.name}</span>
                          <span className={`sponsors-role-badge${isVip ? ' is-vip' : ''}`}>
                            {isVip
                              ? t('sponsors.roleVip', 'Honorary Navigator')
                              : t('sponsors.roleGuardian', 'Starlight Guardian')}
                          </span>
                        </div>
                        <div className="sponsors-card-meta">
                          <span>{getTierLabel(sponsor)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="sponsors-amount">{sponsor.amountLabel}</span>
                          {sponsor.date ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="sponsors-date">{sponsor.date}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <span className="sponsors-card-hint">
                      {t('sponsors.plaqueHint', 'Plaque')} ›
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="sponsors-empty-seat">
                <div className="sponsors-empty-icon" aria-hidden="true">✨</div>
                <div className="sponsors-empty-title">
                  {t('sponsors.emptySeatTitle', 'Spotlight seat is ready and waiting')}
                </div>
                <div className="sponsors-empty-desc">
                  {t(
                    'sponsors.emptySeatDesc',
                    'Your kindness this cycle will be celebrated right here under the stars.',
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Legacy / earlier sponsors wall */}
      {legacy.length > 0 ? (
        <>
          <div className="sponsors-divider">
            <span className="sponsors-divider-line left" aria-hidden="true" />
            <span className="sponsors-divider-text">
              ✦{' '}
              {t('sponsors.legacyDivider', {
                defaultValue: 'Earlier Starlight · Eternal Wall ({{count}})',
                count: legacy.length,
              })}{' '}
              ✦
            </span>
            <span className="sponsors-divider-line right" aria-hidden="true" />
          </div>

          <div className="sponsors-legacy-grid">
            {legacy.map((sponsor, idx) => {
              const isVip = isVipSponsor(sponsor);
              return (
                <button
                  key={sponsor.id}
                  type="button"
                  className={`sponsors-legacy-pill${isVip ? ' is-vip' : ''}`}
                  style={{ animationDelay: `${idx * 50}ms` }}
                  onClick={(e) => openPlaque(sponsor, e.clientX, e.clientY)}
                >
                  <div className="sponsors-legacy-avatar-wrap">
                    <div
                      className="sponsors-legacy-avatar"
                      style={{ background: getSponsorGradient(sponsor.order) }}
                    >
                      {getSponsorInitial(sponsor.name)}
                    </div>
                    {isVip ? <span className="sponsors-legacy-crown" aria-hidden="true">👑</span> : null}
                  </div>
                  <div className="sponsors-legacy-info">
                    <div className="sponsors-legacy-row">
                      <span className="sponsors-legacy-name">{sponsor.name}</span>
                      <span className="sponsors-legacy-amount">{sponsor.amountLabel}</span>
                    </div>
                    <div className="sponsors-legacy-row secondary">
                      <span className="sponsors-legacy-role">
                        {isVip
                          ? t('sponsors.roleVip', 'Honorary Navigator')
                          : sponsor.date
                            ? t('sponsors.roleGuardian', 'Starlight Guardian')
                            : t('sponsors.rolePioneer', 'Early Spark Pioneer')}
                      </span>
                      <span className="sponsors-legacy-date">
                        {sponsor.date ? sponsor.date.slice(5) : t('sponsors.earlyBadge', 'Early')}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      ) : null}

      <div className="sponsors-total-footer">
        {t('sponsors.totalRemembered', {
          defaultValue: '{{count}} sponsors in total · Remembered forever',
          count: sponsors.length,
        })}
      </div>

      <SponsorPlaqueModal
        sponsor={selectedSponsor}
        onClose={closePlaque}
        onCelebrate={onCelebrate}
      />
    </section>
  );
};

export default SponsorsSection;
