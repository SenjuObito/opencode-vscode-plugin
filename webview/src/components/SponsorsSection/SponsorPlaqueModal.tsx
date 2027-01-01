import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { CodiconSvg } from '../CodiconSvg';
import type { SponsorEntry } from '../../version/sponsors';
import {
  formatSponsorNumber,
  getSponsorGradient,
  getSponsorInitial,
  isVipSponsor,
} from '../../version/sponsorUtils';

interface SponsorPlaqueModalProps {
  sponsor: SponsorEntry | null;
  onClose: () => void;
  onCelebrate: (x: number, y: number, count?: number) => void;
}

/**
 * Exclusive commemorative honor plaque shown when clicking any sponsor card.
 * Captures Escape in the capture phase so it closes only the plaque rather than
 * dismissing the parent changelog dialog.
 */
const SponsorPlaqueModal = ({
  sponsor,
  onClose,
  onCelebrate,
}: SponsorPlaqueModalProps) => {
  const { t } = useTranslation();

  useEffect(() => {
    if (!sponsor) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [sponsor, onClose]);

  if (!sponsor) return null;

  const isVip = isVipSponsor(sponsor);
  const roleText = isVip
    ? t('sponsors.roleVip', 'Honorary Navigator')
    : sponsor.date
      ? t('sponsors.roleGuardian', 'Starlight Guardian')
      : t('sponsors.rolePioneer', 'Early Spark Pioneer');
  const tierText = isVip
    ? t('sponsors.tierVip', 'Crowned Sponsor')
    : sponsor.amount >= 50
      ? t('sponsors.tierDeluxe', 'Deluxe Tea Bucket')
      : t('sponsors.tierRegular', 'Warm Milk Tea ×1');
  const quoteText = isVip
    ? t(
      'sponsors.quoteVip',
      'Your generous support lights the brightest beacon in this starfield. Thank you for powering OpenCode Buddy forward!',
    )
    : sponsor.date
      ? t(
        'sponsors.quoteGuardian',
        'Your kindness gives every commit and every iteration real warmth. Thank you for walking this open-source journey with us!',
      )
      : t(
        'sponsors.quotePioneer',
        'You brought warmth when this project was still a tiny seed. Your early trust will shine in our starfield forever.',
      );

  return (
    <div
      className="sponsor-plaque-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={sponsor.name}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="sponsors-aurora-frame sponsor-plaque-frame">
        <div className="sponsors-aurora-inner sponsors-shimmer-card sponsor-plaque-body">
          <div className="sponsor-plaque-top">
            <span className="sponsor-plaque-no">{formatSponsorNumber(sponsor.order)}</span>
            <button
              type="button"
              className="sponsor-plaque-close"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label={t('common.close')}
            >
              <CodiconSvg name="close" className="codicon codicon-close" />
            </button>
          </div>

          <div className="sponsor-plaque-avatar-wrap">
            <div className="sponsor-plaque-orbit" aria-hidden="true" />
            <div
              className="sponsor-plaque-avatar"
              style={{ background: getSponsorGradient(sponsor.order) }}
            >
              {getSponsorInitial(sponsor.name)}
            </div>
          </div>

          <div className="sponsor-plaque-identity">
            <span className="sponsor-plaque-role">
              {isVip ? '👑 ' : '✦ '}
              {roleText}
            </span>
            <h4 className="sponsor-plaque-name">{sponsor.name}</h4>
            <p className="sponsor-plaque-date">
              {sponsor.date
                ? t('sponsors.litOnDate', {
                  defaultValue: 'Lit on {{date}}',
                  date: sponsor.date,
                })
                : t('sponsors.earlyArchive', 'Founding archive')}
            </p>
          </div>

          <div className="sponsor-plaque-quote">
            <p>{quoteText}</p>
          </div>

          <div className="sponsor-plaque-footer">
            <div className="sponsor-plaque-mark">
              <span className="sponsor-plaque-mark-label">
                {t('sponsors.energyMark', 'Energy Mark')}
              </span>
              <span className="sponsor-plaque-mark-value">
                {tierText} · {sponsor.amountLabel}
              </span>
            </div>
            <button
              type="button"
              className="sponsor-plaque-spark-btn"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                onCelebrate(rect.left + rect.width / 2, rect.top, 68);
              }}
            >
              ✨ {t('sponsors.lightStarlight', 'Light Starlight')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SponsorPlaqueModal;
