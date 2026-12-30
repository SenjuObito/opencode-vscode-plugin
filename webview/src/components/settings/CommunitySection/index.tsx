import { CodiconSvg } from '../../CodiconSvg';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import ChangelogDialog from '../../ChangelogDialog';
import {
  getActiveAnnouncements,
  markAnnouncementsSeen,
} from '../../../version/announcements';
import { GITHUB_REPO_URL as GITHUB_URL } from '../../../version/githubReleases';
import { requestReleases, useReleases } from '../../../version/releasesStore';
import walletImage from '../../../assets/images/wallet.png';
import walletAlipayImage from '../../../assets/images/wallet-alipay.png';
import walletPaypalImage from '../../../assets/images/wallet-paypal.png';
import contactDouyinImage from '../../../assets/images/contact-douyin.jpg';
import contactXiaohongshuImage from '../../../assets/images/contact-xiaohongshu.jpg';
import { SettingInfoIcon } from '../BasicConfigSection/SettingInfoIcon';
import styles from './style.module.less';

interface CommunitySectionProps {
  addToast: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const CommunitySection = ({ addToast }: CommunitySectionProps) => {
  const { t } = useTranslation();
  const [showChangelog, setShowChangelog] = useState(false);
  const releases = useReleases();
  const lastToastedErrorRef = useRef<string | undefined>(undefined);

  // Shown while the history dialog is open; closing it marks the announcements
  // as read so the automatic startup dialog does not repeat them.
  const announcements = useMemo(
    () => (showChangelog ? getActiveAnnouncements() : []),
    [showChangelog],
  );

  const handleCloseChangelog = useCallback(() => {
    markAnnouncementsSeen(announcements.map((announcement) => announcement.id));
    setShowChangelog(false);
  }, [announcements]);

  const handleCopyGitHub = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(GITHUB_URL);
      addToast(t('settings.githubCopied'), 'success');
    } catch {
      addToast(t('settings.githubCopyFailed'), 'error');
    }
  }, [addToast, t]);

  const handleOpenChangelog = useCallback(() => {
    lastToastedErrorRef.current = undefined;
    setShowChangelog(true);
    requestReleases(true);
  }, []);

  useEffect(() => {
    if (!showChangelog || releases.loading || releases.source !== 'fallback' || !releases.error) {
      return;
    }
    if (lastToastedErrorRef.current === releases.error) {
      return;
    }
    lastToastedErrorRef.current = releases.error;
    addToast(
      t(
        'settings.versionHistoryLoadFailed',
        'Failed to fetch latest releases, showing bundled changelog',
      ),
      'warning',
    );
  }, [addToast, releases.error, releases.loading, releases.source, showChangelog, t]);

  return (
    <div className={styles.configSection}>
      {/* Card 1: Donation QR codes */}
      <div className={styles.v2Card}>
        <div className={styles.v2CardSection}>
          <div className={styles.v2SectionHead}>
            <span className={styles.v2SectionLabel}>{t('settings.community.title')}</span>
            <SettingInfoIcon text={t('settings.communityDesc')} />
          </div>
          <div className={styles.v2QrGrid3}>
            <div className={styles.v2QrItem}>
              <img
                src={walletImage}
                alt={t('settings.communityQrAlt')}
                className={styles.v2QrImage}
              />
              <p className={styles.v2QrLabel}>{t('settings.communityQrTipWechat')}</p>
            </div>
            <div className={styles.v2QrItem}>
              <img
                src={walletAlipayImage}
                alt={t('settings.communityQrAltAlipay')}
                className={styles.v2QrImage}
              />
              <p className={styles.v2QrLabel}>{t('settings.communityQrTipAlipay')}</p>
            </div>
            <div className={styles.v2QrItem}>
              <img
                src={walletPaypalImage}
                alt={t('settings.communityQrAltPayPal')}
                className={styles.v2QrImage}
              />
              <p className={styles.v2QrLabel}>{t('settings.communityQrTipPayPal')}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Card 2: Contact / Social QR codes */}
      <div className={styles.v2Card}>
        <div className={styles.v2CardSection}>
          <div className={styles.v2SectionHead}>
            <span className={styles.v2SectionLabel}>{t('settings.contactTitle')}</span>
            <SettingInfoIcon text={t('settings.contactDesc')} />
          </div>
          <div className={styles.v2QrGrid2}>
            <div className={styles.v2QrItem}>
              <img
                src={contactDouyinImage}
                alt={t('settings.contactDouyin')}
                className={styles.v2QrImage}
              />
              <p className={styles.v2QrLabel}>{t('settings.contactDouyin')}</p>
            </div>
            <div className={styles.v2QrItem}>
              <img
                src={contactXiaohongshuImage}
                alt={t('settings.contactXiaohongshu')}
                className={styles.v2QrImage}
              />
              <p className={styles.v2QrLabel}>{t('settings.contactXiaohongshu')}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Card 3: Open source & Version history (with category title header) */}
      <div className={styles.v2Card}>
        <div className={styles.v2CardTitleRow}>
          <span className={styles.v2SectionLabel}>
            {t('settings.openSourceAndVersion', { defaultValue: '开源与版本' })}
          </span>
          <SettingInfoIcon text={t('settings.versionHistoryDesc')} />
        </div>
        <div className={styles.v2Row}>
          <div className={styles.v2RowLabelWrap}>
            <span className={styles.v2RowLabel}>{t('settings.githubTitle')}</span>
            <SettingInfoIcon text={t('settings.githubDesc')} />
          </div>
          <button type="button" className={styles.v2PillBtn} onClick={handleCopyGitHub}>
            <CodiconSvg name="github" className="codicon codicon-github" />
            <span>{t('settings.githubCopyBtn')}</span>
          </button>
        </div>
        <div className={styles.v2Row}>
          <div className={styles.v2RowLabelWrap}>
            <span className={styles.v2RowLabel}>{t('settings.versionHistory')}</span>
            <SettingInfoIcon text={t('settings.versionHistoryDesc')} />
          </div>
          <button type="button" className={styles.v2PillBtn} onClick={handleOpenChangelog}>
            <span className={`codicon ${releases.loading ? 'codicon-loading codicon-modifier-spin' : 'codicon-history'}`} />
            <span>{t('settings.versionHistory')}</span>
          </button>
        </div>
      </div>

      <ChangelogDialog
        isOpen={showChangelog}
        onClose={handleCloseChangelog}
        entries={releases.entries}
        loading={releases.loading && releases.entries.length === 0}
        error={releases.source === 'fallback' ? releases.error : undefined}
        announcements={announcements}
        onOpenSupportPage={handleCloseChangelog}
      />
    </div>
  );
};

export default CommunitySection;
