import { CodiconSvg } from '../../CodiconSvg';
import styles from './style.module.less';
import { useTranslation } from 'react-i18next';
import { SettingInfoIcon } from './SettingInfoIcon';

export interface EnvironmentTabProps {
  opencodeCliPath?: string;
  onOpencodeCliPathChange?: (path: string) => void;
  onSaveOpencodeCliPath?: () => void;
  savingOpencodeCliPath?: boolean;
  workingDirectory?: string;
  onWorkingDirectoryChange?: (dir: string) => void;
  onSaveWorkingDirectory?: () => void;
  savingWorkingDirectory?: boolean;
}

const EnvironmentTab = ({
  opencodeCliPath = '',
  onOpencodeCliPathChange = () => {},
  onSaveOpencodeCliPath = () => {},
  savingOpencodeCliPath = false,
  workingDirectory = '',
  onWorkingDirectoryChange = () => {},
  onSaveWorkingDirectory = () => {},
  savingWorkingDirectory = false,
}: EnvironmentTabProps) => {
  const { t } = useTranslation();

  return (
    <div className={styles.tabContent}>
      <div className={styles.groupCard}>
        <div className={styles.groupCardHeader}>
          <div className={styles.groupCardTitle}>OpenCode</div>
          <div className={styles.groupCardDesc}>{t('settings.basic.opencodeCliPath.hint')}</div>
        </div>

        {/* OpenCode CLI path */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.opencodeCliPath.label')}
              <SettingInfoIcon text={t('settings.basic.opencodeCliPath.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.compactInputGroup}>
              <input
                type="text"
                className={styles.compactPathInput}
                placeholder={t('settings.basic.opencodeCliPath.placeholder')}
                value={opencodeCliPath}
                onChange={(e) => onOpencodeCliPathChange(e.target.value)}
              />
              <button
                className={styles.compactSaveBtn}
                onClick={onSaveOpencodeCliPath}
                disabled={savingOpencodeCliPath}
              >
                {savingOpencodeCliPath && (
                  <CodiconSvg name="loading" spin className="codicon codicon-loading" />
                )}
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>

        {/* Working directory */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.workingDirectory.label')}
              <SettingInfoIcon text={t('settings.basic.workingDirectory.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.compactInputGroup}>
              <input
                type="text"
                className={styles.compactPathInput}
                placeholder={t('settings.basic.workingDirectory.placeholder')}
                value={workingDirectory}
                onChange={(e) => onWorkingDirectoryChange(e.target.value)}
              />
              <button
                className={styles.compactSaveBtn}
                onClick={onSaveWorkingDirectory}
                disabled={savingWorkingDirectory}
              >
                {savingWorkingDirectory && (
                  <CodiconSvg name="loading" spin className="codicon codicon-loading" />
                )}
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EnvironmentTab;
