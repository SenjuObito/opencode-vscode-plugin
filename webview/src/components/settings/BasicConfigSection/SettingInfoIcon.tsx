import styles from './style.module.less';

interface SettingInfoIconProps {
  text?: string;
}

export function SettingInfoIcon({ text }: SettingInfoIconProps) {
  if (!text) return null;
  return (
    <span
      className={styles.settingInfoIcon}
      data-tooltip={text}
      tabIndex={0}
      role="img"
      aria-label={text}
    >
      <span className="codicon codicon-info" aria-hidden="true" />
    </span>
  );
}
