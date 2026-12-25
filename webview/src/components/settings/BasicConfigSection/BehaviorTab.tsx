import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import styles from './style.module.less';
import { useTranslation } from 'react-i18next';
import { DEFAULT_PERMISSION_DIALOG_TIMEOUT_SECONDS } from '../../../utils/permissionDialogTimeout';
import { PermissionDialogTimeoutSetting } from './PermissionDialogTimeoutSetting';
import { SettingInfoIcon } from './SettingInfoIcon';

/** Upward-opening custom select for sound selection (avoids JCEF clipping) */
const SoundSelectUpward = ({
  value,
  onChange,
  options,
  onTestSound,
  testSoundLabel,
}: {
  value: string;
  onChange: (val: string) => void;
  options: { value: string; label: string }[];
  onTestSound: () => void;
  testSoundLabel: string;
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedLabel = options.find((o) => o.value === value)?.label ?? value;

  const handleClickOutside = useCallback((e: MouseEvent) => {
    if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
      setOpen(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open, handleClickOutside]);

  return (
    <div className={styles.soundSelectRow}>
      <div className={styles.upwardSelect} ref={containerRef}>
        <button
          type="button"
          className={`${styles.upwardSelectTrigger} ${open ? styles.open : ''}`}
          onClick={() => setOpen((prev) => !prev)}
        >
          {selectedLabel}
        </button>
        {open && (
          <div className={styles.upwardSelectDropdown}>
            {options.map((opt) => (
              <div
                key={opt.value}
                className={`${styles.upwardSelectOption} ${opt.value === value ? styles.selected : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                {opt.label}
              </div>
            ))}
          </div>
        )}
      </div>
      <button
        className={styles.soundTestBtn}
        onClick={onTestSound}
        title={testSoundLabel}
      >
        <span className="codicon codicon-play" />
      </button>
    </div>
  );
};

export interface BehaviorTabProps {
  sendShortcut?: 'enter' | 'cmdEnter';
  onSendShortcutChange?: (shortcut: 'enter' | 'cmdEnter') => void;
  autoOpenFileEnabled?: boolean;
  onAutoOpenFileEnabledChange?: (enabled: boolean) => void;
  diffExpandedByDefault?: boolean;
  onDiffExpandedByDefaultChange?: (enabled: boolean) => void;
  /**
   * Whether the "create new session with existing messages" confirm dialog is
   * enabled (i.e. shown). Positive semantics: `true` = dialog shows, `false` =
   * silently create the new session. Default `true` to preserve safer behaviour
   * for upgrading users.
   */
  /**
   * Whether the "compact session" confirm dialog is enabled (i.e. shown).
   * Positive semantics: `true` = dialog shows, `false` = silently compact.
   * Default `true` to preserve safer behaviour for upgrading users.
   */
  compactConfirmEnabled?: boolean;
  onCompactConfirmEnabledChange?: (enabled: boolean) => void;
  soundNotificationEnabled?: boolean;
  onSoundNotificationEnabledChange?: (enabled: boolean) => void;
  soundOnlyWhenUnfocused?: boolean;
  onSoundOnlyWhenUnfocusedChange?: (enabled: boolean) => void;
  selectedSound?: string;
  onSelectedSoundChange?: (soundId: string) => void;
  customSoundPath?: string;
  onCustomSoundPathChange?: (path: string) => void;
  onSaveCustomSoundPath?: () => void;
  onTestSound?: () => void;
  onBrowseSound?: () => void;
  taskCompletionNotificationEnabled?: boolean;
  onTaskCompletionNotificationEnabledChange?: (enabled: boolean) => void;
  askUserQuestionNotificationEnabled?: boolean;
  onAskUserQuestionNotificationEnabledChange?: (enabled: boolean) => void;
  detailedOutputEnabled?: boolean;
  onDetailedOutputEnabledChange?: (enabled: boolean) => void;
  systemNotificationOnlyWhenUnfocused?: boolean;
  onSystemNotificationOnlyWhenUnfocusedChange?: (enabled: boolean) => void;
  askUserQuestionSoundNotificationEnabled?: boolean;
  onAskUserQuestionSoundNotificationEnabledChange?: (enabled: boolean) => void;
  permissionDialogTimeoutSeconds?: number;
  onPermissionDialogTimeoutChange?: (seconds: number) => void;
}

const BehaviorTab = ({
  sendShortcut = 'enter',
  onSendShortcutChange = () => {},
  autoOpenFileEnabled = true,
  onAutoOpenFileEnabledChange = () => {},
  diffExpandedByDefault = false,
  onDiffExpandedByDefaultChange = () => {},
  compactConfirmEnabled = true,
  onCompactConfirmEnabledChange = () => {},
  soundNotificationEnabled = false,
  onSoundNotificationEnabledChange = () => {},
  soundOnlyWhenUnfocused = false,
  onSoundOnlyWhenUnfocusedChange = () => {},
  selectedSound = 'default',
  onSelectedSoundChange = () => {},
  customSoundPath = '',
  onCustomSoundPathChange = () => {},
  onSaveCustomSoundPath = () => {},
  onTestSound = () => {},
  onBrowseSound = () => {},
  taskCompletionNotificationEnabled = false,
  onTaskCompletionNotificationEnabledChange = () => {},
  askUserQuestionNotificationEnabled = false,
  onAskUserQuestionNotificationEnabledChange = () => {},
  detailedOutputEnabled = false,
  onDetailedOutputEnabledChange = () => {},
  systemNotificationOnlyWhenUnfocused = false,
  onSystemNotificationOnlyWhenUnfocusedChange = () => {},
  askUserQuestionSoundNotificationEnabled = false,
  onAskUserQuestionSoundNotificationEnabledChange = () => {},
  permissionDialogTimeoutSeconds = DEFAULT_PERMISSION_DIALOG_TIMEOUT_SECONDS,
  onPermissionDialogTimeoutChange = () => {},
}: BehaviorTabProps) => {
  const { t } = useTranslation();

  const soundOptions = useMemo(() => [
    { value: 'default', label: t('settings.basic.soundNotification.soundDefault') },
    { value: 'chime', label: t('settings.basic.soundNotification.soundChime') },
    { value: 'bell', label: t('settings.basic.soundNotification.soundBell') },
    { value: 'ding', label: t('settings.basic.soundNotification.soundDing') },
    { value: 'success', label: t('settings.basic.soundNotification.soundSuccess') },
    { value: 'custom', label: t('settings.basic.soundNotification.soundCustom') },
  ], [t]);
  const hasAnySystemNotificationEnabled =
    taskCompletionNotificationEnabled || askUserQuestionNotificationEnabled;
  const hasAnySoundNotificationEnabled = soundNotificationEnabled || askUserQuestionSoundNotificationEnabled;
  const hasAnyNotificationDetailSetting =
    hasAnySystemNotificationEnabled || hasAnySoundNotificationEnabled;

  return (
    <div className={styles.tabContent}>
      {/* Card 1: Interaction & Dialogs */}
      <div className={styles.groupCard}>
        {/* Send shortcut */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.sendShortcut.label')}
              <SettingInfoIcon
                text={sendShortcut === 'enter'
                  ? t('settings.basic.sendShortcut.enterDesc')
                  : t('settings.basic.sendShortcut.cmdEnterDesc')}
              />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.pillSelectWrap}>
              <span className={styles.pillSelectLabel}>
                {sendShortcut === 'enter'
                  ? t('settings.basic.sendShortcut.enter')
                  : t('settings.basic.sendShortcut.cmdEnter')}
              </span>
              <select
                className={styles.pillSelectNative}
                aria-label={t('settings.basic.sendShortcut.label')}
                value={sendShortcut}
                onChange={(e) => onSendShortcutChange(e.target.value as 'enter' | 'cmdEnter')}
              >
                <option value="enter">{t('settings.basic.sendShortcut.enter')}</option>
                <option value="cmdEnter">{t('settings.basic.sendShortcut.cmdEnter')}</option>
              </select>
            </div>
          </div>
        </div>

        {/* Auto open file */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.autoOpenFile.label')}
              <SettingInfoIcon text={t('settings.basic.autoOpenFile.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <label className={styles.toggleWrapper}>
              <input
                type="checkbox"
                className={styles.toggleInput}
                checked={autoOpenFileEnabled}
                onChange={(e) => onAutoOpenFileEnabledChange(e.target.checked)}
              />
              <span className={styles.toggleSlider} />
            </label>
          </div>
        </div>

        {/* Diff expanded by default */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.diffExpanded.label')}
              <SettingInfoIcon text={t('settings.basic.diffExpanded.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <label className={styles.toggleWrapper}>
              <input
                type="checkbox"
                className={styles.toggleInput}
                checked={diffExpandedByDefault}
                onChange={(e) => onDiffExpandedByDefaultChange(e.target.checked)}
              />
              <span className={styles.toggleSlider} />
            </label>
          </div>
        </div>

        {/* Compact confirm dialog */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.compactConfirm.label')}
              <SettingInfoIcon text={t('settings.basic.compactConfirm.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <label className={styles.toggleWrapper}>
              <input
                type="checkbox"
                className={styles.toggleInput}
                checked={compactConfirmEnabled}
                onChange={(e) => onCompactConfirmEnabledChange(e.target.checked)}
              />
              <span className={styles.toggleSlider} />
            </label>
          </div>
        </div>

        {/* Permission dialog timeout */}
        <PermissionDialogTimeoutSetting
          permissionDialogTimeoutSeconds={permissionDialogTimeoutSeconds}
          onPermissionDialogTimeoutChange={onPermissionDialogTimeoutChange}
        />

        {/* Detailed output */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.detailedOutput.label')}
              <SettingInfoIcon text={t('settings.basic.detailedOutput.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <label className={styles.toggleWrapper}>
              <input
                type="checkbox"
                className={styles.toggleInput}
                checked={detailedOutputEnabled}
                onChange={(e) => onDetailedOutputEnabledChange(e.target.checked)}
              />
              <span className={styles.toggleSlider} />
            </label>
          </div>
        </div>
      </div>

      {/* Card 2: Sounds & System Notifications */}
      <div className={styles.groupCard}>
        <div className={styles.groupCardHeader}>
          <div className={styles.groupCardTitle}>{t('settings.basic.soundNotification.label')}</div>
          <div className={styles.groupCardDesc}>{t('settings.basic.soundNotification.hint')}</div>
        </div>

        {/* Task completion sound */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.soundNotification.label')}
              <SettingInfoIcon text={t('settings.basic.soundNotification.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <label className={styles.toggleWrapper}>
              <input
                type="checkbox"
                className={styles.toggleInput}
                checked={soundNotificationEnabled}
                onChange={(e) => onSoundNotificationEnabledChange(e.target.checked)}
              />
              <span className={styles.toggleSlider} />
            </label>
          </div>
        </div>

        {/* AskUserQuestion system notification */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.askUserQuestionNotification.label')}
              <SettingInfoIcon text={t('settings.basic.askUserQuestionNotification.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <label className={styles.toggleWrapper}>
              <input
                type="checkbox"
                className={styles.toggleInput}
                checked={askUserQuestionNotificationEnabled}
                onChange={(e) => onAskUserQuestionNotificationEnabledChange(e.target.checked)}
              />
              <span className={styles.toggleSlider} />
            </label>
          </div>
        </div>

        {/* AskUserQuestion sound */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.askUserQuestionSoundNotification.label')}
              <SettingInfoIcon text={t('settings.basic.askUserQuestionSoundNotification.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <label className={styles.toggleWrapper}>
              <input
                type="checkbox"
                className={styles.toggleInput}
                checked={askUserQuestionSoundNotificationEnabled}
                onChange={(e) => onAskUserQuestionSoundNotificationEnabledChange(e.target.checked)}
              />
              <span className={styles.toggleSlider} />
            </label>
          </div>
        </div>

        {/* Task completion system notification */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.taskCompletionNotification.label')}
              <SettingInfoIcon text={t('settings.basic.taskCompletionNotification.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <label className={styles.toggleWrapper}>
              <input
                type="checkbox"
                className={styles.toggleInput}
                checked={taskCompletionNotificationEnabled}
                onChange={(e) => onTaskCompletionNotificationEnabledChange(e.target.checked)}
              />
              <span className={styles.toggleSlider} />
            </label>
          </div>
        </div>

        {hasAnyNotificationDetailSetting && hasAnySystemNotificationEnabled && (
          <div className={styles.settingRow}>
            <div className={styles.settingRowMeta}>
              <span className={styles.settingRowLabel}>
                {t('settings.basic.systemNotificationOnlyWhenUnfocused.label')}
                <SettingInfoIcon text={t('settings.basic.systemNotificationOnlyWhenUnfocused.hint')} />
              </span>
            </div>
            <div className={styles.settingRowControl}>
              <label className={styles.toggleWrapper}>
                <input
                  type="checkbox"
                  className={styles.toggleInput}
                  checked={systemNotificationOnlyWhenUnfocused}
                  onChange={(e) => onSystemNotificationOnlyWhenUnfocusedChange(e.target.checked)}
                />
                <span className={styles.toggleSlider} />
              </label>
            </div>
          </div>
        )}

        {hasAnyNotificationDetailSetting && hasAnySoundNotificationEnabled && (
          <>
            <div className={styles.settingRow}>
              <div className={styles.settingRowMeta}>
                <span className={styles.settingRowLabel}>
                  {t('settings.basic.soundNotification.onlyWhenUnfocused')}
                  <SettingInfoIcon text={t('settings.basic.soundNotification.onlyWhenUnfocusedHint')} />
                </span>
              </div>
              <div className={styles.settingRowControl}>
                <label className={styles.toggleWrapper}>
                  <input
                    type="checkbox"
                    className={styles.toggleInput}
                    checked={soundOnlyWhenUnfocused}
                    onChange={(e) => onSoundOnlyWhenUnfocusedChange(e.target.checked)}
                  />
                  <span className={styles.toggleSlider} />
                </label>
              </div>
            </div>

            <div className={styles.settingRow}>
              <div className={styles.settingRowMeta}>
                <span className={styles.settingRowLabel}>{t('settings.basic.soundNotification.selectSound')}</span>
              </div>
              <div className={styles.settingRowControl}>
                <SoundSelectUpward
                  value={selectedSound}
                  onChange={onSelectedSoundChange}
                  options={soundOptions}
                  onTestSound={onTestSound}
                  testSoundLabel={t('settings.basic.soundNotification.testSound')}
                />
              </div>
            </div>

            {selectedSound === 'custom' && (
              <div className={styles.settingRowBlock}>
                <div className={styles.nodePathInputWrapper}>
                  <input
                    type="text"
                    className={styles.nodePathInput}
                    placeholder={t('settings.basic.soundNotification.customSoundPlaceholder')}
                    value={customSoundPath}
                    onChange={(e) => onCustomSoundPathChange(e.target.value)}
                  />
                  <button
                    className={styles.compactSaveBtn}
                    onClick={onBrowseSound}
                    title={t('settings.basic.soundNotification.browse')}
                  >
                    <span className="codicon codicon-folder-opened" />
                  </button>
                  <button
                    className={styles.compactSaveBtn}
                    onClick={onSaveCustomSoundPath}
                  >
                    {t('common.save')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default BehaviorTab;
