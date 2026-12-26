import { CodiconSvg } from '../../CodiconSvg';
import styles from './style.module.less';
import { useTranslation } from 'react-i18next';

interface SettingsHeaderProps {
  onClose: () => void;
  sectionTitle?: string;
}

const SettingsHeader = ({ onClose, sectionTitle }: SettingsHeaderProps) => {
  const { t } = useTranslation();

  return (
    <div className={styles.header}>
      <button className={styles.backBtn} onClick={onClose} data-tooltip={t('common.back')}>
        <CodiconSvg name="chevron-left" className="codicon codicon-chevron-left" />
        <span>{t('common.back')}</span>
      </button>
      <h2 className={styles.title}>
        {sectionTitle ? `${t('settings.title')} · ${sectionTitle}` : t('settings.title')}
      </h2>
      <span className={styles.headerSpacer} aria-hidden="true" />
    </div>
  );
};

export default SettingsHeader;
