import { useState, useRef, useEffect, useMemo } from 'react';
import styles from './style.module.less';
import { useTranslation } from 'react-i18next';
import type { DiffThemeMode } from '../../../utils/diffTheme';
import {
  getUiPreferences,
  updateUiPreferences,
  SESSION_LAYOUT_CHANGED_EVENT,
  type SessionLayout,
  type SessionLayoutChangedDetail,
} from '../../../utils/uiPreferences';
import type { UiFontConfig, CodeFontConfig } from '../hooks/useSettingsBasicActions';
import { SettingInfoIcon } from './SettingInfoIcon';

// Preset colors (module-level constants to avoid recreating on each render)
const DARK_PRESETS = [
  { color: '#1e1e1e', label: 'Default' },
  { color: '#1a1b26', label: 'Tokyo Night' },
  { color: '#282c34', label: 'One Dark' },
  { color: '#2b2d30', label: 'JetBrains' },
  { color: '#0d1117', label: 'GitHub Dark' },
  { color: '#1e1f29', label: 'Dracula' },
  { color: '#262335', label: 'SynthWave' },
  { color: '#292d3e', label: 'Palenight' },
];

const LIGHT_PRESETS = [
  { color: '#ffffff', label: 'Default' },
  { color: '#fafafa', label: 'Soft White' },
  { color: '#f5f5f5', label: 'Light Gray' },
  { color: '#faf4ed', label: 'Rose Pine' },
  { color: '#f6f8fa', label: 'GitHub Light' },
  { color: '#fffbf0', label: 'Warm' },
  { color: '#f0f4f8', label: 'Cool Blue' },
  { color: '#f5f0eb', label: 'Solarized' },
];

const DEFAULT_DARK_BG = '#1e1e1e';
const DEFAULT_LIGHT_BG = '#ffffff';

// Shared chat header and status bar color presets
const CHAT_BAR_DARK_PRESETS = [
  { color: '#252526', label: 'Default' },
  { color: '#1e3a5f', label: 'Midnight Blue' },
  { color: '#263f36', label: 'Forest' },
  { color: '#3b3151', label: 'Purple' },
  { color: '#4a3428', label: 'Coffee' },
  { color: '#3f2b36', label: 'Rose' },
  { color: '#243b4a', label: 'Teal' },
  { color: '#3b3b3b', label: 'Graphite' },
];

const CHAT_BAR_LIGHT_PRESETS = [
  { color: '#f3f3f3', label: 'Default' },
  { color: '#e5f0fb', label: 'Sky' },
  { color: '#e5f2e9', label: 'Mint' },
  { color: '#eee8f7', label: 'Lavender' },
  { color: '#f6ebe3', label: 'Warm' },
  { color: '#f7e8ee', label: 'Rose' },
  { color: '#e4f1f3', label: 'Teal' },
  { color: '#e8e8e8', label: 'Graphite' },
];

const DEFAULT_DARK_CHAT_BAR = '#252526';
const DEFAULT_LIGHT_CHAT_BAR = '#f3f3f3';

// User message bubble color presets
const USER_MSG_DARK_PRESETS = [
  { color: '#005fb8', label: 'Default' },
  { color: '#1a7f37', label: 'Green' },
  { color: '#6e40c9', label: 'Purple' },
  { color: '#9a6700', label: 'Amber' },
  { color: '#cf222e', label: 'Red' },
  { color: '#0e6b8a', label: 'Teal' },
  { color: '#6b4c9a', label: 'Violet' },
  { color: '#4a5568', label: 'Gray' },
];

const USER_MSG_LIGHT_PRESETS = [
  { color: '#0078d4', label: 'Default' },
  { color: '#1a7f37', label: 'Green' },
  { color: '#8250df', label: 'Purple' },
  { color: '#bf8700', label: 'Amber' },
  { color: '#cf222e', label: 'Red' },
  { color: '#0e8a9a', label: 'Teal' },
  { color: '#7c5cbf', label: 'Violet' },
  { color: '#57606a', label: 'Gray' },
];

const DEFAULT_DARK_USER_MSG = '#005fb8';
const DEFAULT_LIGHT_USER_MSG = '#0078d4';
const UI_FONT_SELECT_ID = 'settings-ui-font-select';
const UI_FONT_CUSTOM_PATH_ID = 'settings-ui-font-custom-path';
const CODE_FONT_SELECT_ID = 'settings-code-font-select';
const CODE_FONT_CUSTOM_PATH_ID = 'settings-code-font-custom-path';
const FOLLOW_IDEA_LANGUAGE = '__follow_idea__';

function getSwatchStyle(color: string): React.CSSProperties {
  return { backgroundColor: color };
}

export interface AppearanceTabProps {
  theme: 'light' | 'dark' | 'system';
  onThemeChange: (theme: 'light' | 'dark' | 'system') => void;
  fontSizeLevel: number;
  onFontSizeLevelChange: (level: number) => void;
  editorFontConfig?: {
    fontFamily: string;
    fontSize: number;
    lineSpacing: number;
  };
  uiFontConfig?: UiFontConfig;
  codeFontConfig?: CodeFontConfig;
  systemFonts?: string[];
  onUiFontSelectionChange?: (selection: string) => void;
  onSaveUiFontCustomPath?: (path: string) => void;
  onBrowseUiFontFile?: () => void;
  onCodeFontSelectionChange?: (selection: string) => void;
  onSaveCodeFontCustomPath?: (path: string) => void;
  onBrowseCodeFontFile?: () => void;
  chatBgColor?: string;
  onChatBgColorChange?: (color: string) => void;
  userMsgColor?: string;
  onUserMsgColorChange?: (color: string) => void;
  chatBarColor?: string;
  onChatBarColorChange?: (color: string) => void;
  diffTheme?: DiffThemeMode;
  onDiffThemeChange?: (theme: DiffThemeMode) => void;
}

const AppearanceTab = ({
  theme,
  onThemeChange,
  fontSizeLevel,
  onFontSizeLevelChange,
  editorFontConfig,
  uiFontConfig,
  codeFontConfig,
  systemFonts = [],
  onUiFontSelectionChange = () => {},
  onSaveUiFontCustomPath = () => {},
  onBrowseUiFontFile = () => {},
  onCodeFontSelectionChange = () => {},
  onSaveCodeFontCustomPath = () => {},
  onBrowseCodeFontFile = () => {},
  chatBgColor = '',
  onChatBgColorChange = () => {},
  userMsgColor = '',
  onUserMsgColorChange = () => {},
  chatBarColor = '',
  onChatBarColorChange = () => {},
  diffTheme = 'follow',
  onDiffThemeChange = () => {},
}: AppearanceTabProps) => {
  const { t, i18n } = useTranslation();
  const colorInputRef = useRef<HTMLInputElement>(null);
  const userMsgColorInputRef = useRef<HTMLInputElement>(null);
  const chatBarColorInputRef = useRef<HTMLInputElement>(null);
  const [hexInput, setHexInput] = useState(chatBgColor || '');
  const [userMsgHexInput, setUserMsgHexInput] = useState(userMsgColor || '');
  const [chatBarHexInput, setChatBarHexInput] = useState(chatBarColor || '');
  const [selectedUiFontOption, setSelectedUiFontOption] = useState(() => {
    if (!uiFontConfig || uiFontConfig.mode === 'followEditor') return 'followEditor';
    if (uiFontConfig.mode === 'named' && uiFontConfig.fontFamily) return `named:${uiFontConfig.fontFamily}`;
    return 'customFile';
  });
  const [customFontPathDraft, setCustomFontPathDraft] = useState(uiFontConfig?.customFontPath || '');
  const [selectedCodeFontOption, setSelectedCodeFontOption] = useState(() => {
    if (!codeFontConfig || codeFontConfig.mode === 'followEditor') return 'followEditor';
    if (codeFontConfig.mode === 'named' && codeFontConfig.fontFamily) return `named:${codeFontConfig.fontFamily}`;
    return 'customFile';
  });
  const [customCodeFontPathDraft, setCustomCodeFontPathDraft] = useState(codeFontConfig?.customFontPath || '');
  const [languageSelection, setLanguageSelection] = useState(() => (
    localStorage.getItem('languageSelectionMode') === 'followIdea'
      ? FOLLOW_IDEA_LANGUAGE
      : (i18n.language || 'zh')
  ));
  const [sessionLayout, setSessionLayout] = useState<SessionLayout>(() => getUiPreferences().sessionLayout);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<SessionLayoutChangedDetail>).detail;
      if (detail?.layout === 'default' || detail?.layout === 'vertical') {
        setSessionLayout(detail.layout);
      }
    };
    window.addEventListener(SESSION_LAYOUT_CHANGED_EVENT, handler);
    return () => window.removeEventListener(SESSION_LAYOUT_CHANGED_EVENT, handler);
  }, []);

  const handleSessionLayoutChange = (layout: SessionLayout) => {
    setSessionLayout(layout);
    updateUiPreferences({ sessionLayout: layout });
  };

  useEffect(() => {
    setHexInput(chatBgColor || '');
  }, [chatBgColor]);

  useEffect(() => {
    setUserMsgHexInput(userMsgColor || '');
  }, [userMsgColor]);

  useEffect(() => {
    setChatBarHexInput(chatBarColor || '');
  }, [chatBarColor]);

  useEffect(() => {
    if (!uiFontConfig || uiFontConfig.mode === 'followEditor') {
      setSelectedUiFontOption('followEditor');
    } else if (uiFontConfig.mode === 'named' && uiFontConfig.fontFamily) {
      setSelectedUiFontOption(`named:${uiFontConfig.fontFamily}`);
    } else {
      setSelectedUiFontOption('customFile');
    }
    setCustomFontPathDraft(uiFontConfig?.customFontPath || '');
  }, [uiFontConfig]);

  useEffect(() => {
    if (!codeFontConfig || codeFontConfig.mode === 'followEditor') {
      setSelectedCodeFontOption('followEditor');
    } else if (codeFontConfig.mode === 'named' && codeFontConfig.fontFamily) {
      setSelectedCodeFontOption(`named:${codeFontConfig.fontFamily}`);
    } else {
      setSelectedCodeFontOption('customFile');
    }
    setCustomCodeFontPathDraft(codeFontConfig?.customFontPath || '');
  }, [codeFontConfig]);

  useEffect(() => {
    const resync = () => {
      setLanguageSelection(
        localStorage.getItem('languageSelectionMode') === 'followIdea'
          ? FOLLOW_IDEA_LANGUAGE
          : (i18n.language || 'zh')
      );
    };
    resync();
    window.addEventListener('language-config-applied', resync);
    return () => window.removeEventListener('language-config-applied', resync);
  }, [i18n.language]);

  const resolvedTheme = useMemo(() => {
    if (theme !== 'system') return theme;
    return (document.documentElement.getAttribute('data-theme') as 'light' | 'dark') || 'dark';
  }, [theme]);

  const defaultBgColor = resolvedTheme === 'light' ? DEFAULT_LIGHT_BG : DEFAULT_DARK_BG;
  const presets = resolvedTheme === 'light' ? LIGHT_PRESETS : DARK_PRESETS;

  const defaultUserMsgColor = resolvedTheme === 'light' ? DEFAULT_LIGHT_USER_MSG : DEFAULT_DARK_USER_MSG;
  const userMsgPresets = resolvedTheme === 'light' ? USER_MSG_LIGHT_PRESETS : USER_MSG_DARK_PRESETS;

  const defaultChatBarColor = resolvedTheme === 'light' ? DEFAULT_LIGHT_CHAT_BAR : DEFAULT_DARK_CHAT_BAR;
  const chatBarPresets = resolvedTheme === 'light' ? CHAT_BAR_LIGHT_PRESETS : CHAT_BAR_DARK_PRESETS;

  const handlePresetClick = (color: string) => {
    if (color === defaultBgColor) {
      onChatBgColorChange('');
    } else {
      onChatBgColorChange(color);
    }
  };

  const handleColorInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChatBgColorChange(e.target.value);
  };

  const handleHexInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setHexInput(value);
    if (/^#[0-9a-fA-F]{6}$/.test(value)) {
      onChatBgColorChange(value);
    }
  };

  const handleUserMsgPresetClick = (color: string) => {
    if (color === defaultUserMsgColor) {
      onUserMsgColorChange('');
    } else {
      onUserMsgColorChange(color);
    }
  };

  const handleUserMsgColorInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onUserMsgColorChange(e.target.value);
  };

  const handleUserMsgHexInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setUserMsgHexInput(value);
    if (/^#[0-9a-fA-F]{6}$/.test(value)) {
      onUserMsgColorChange(value);
    }
  };

  const handleChatBarPresetClick = (color: string) => {
    onChatBarColorChange(color === defaultChatBarColor ? '' : color);
  };

  const handleChatBarColorInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChatBarColorChange(e.target.value);
  };

  const handleChatBarHexInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setChatBarHexInput(value);
    if (/^#[0-9a-fA-F]{6}$/.test(value)) {
      onChatBarColorChange(value);
    }
  };

  const isUserMsgPresetActive = (presetColor: string) => {
    if (presetColor === defaultUserMsgColor && !userMsgColor) return true;
    return userMsgColor.toLowerCase() === presetColor.toLowerCase();
  };

  const isPresetActive = (presetColor: string) => {
    if (presetColor === defaultBgColor && !chatBgColor) return true;
    return chatBgColor.toLowerCase() === presetColor.toLowerCase();
  };

  const isChatBarPresetActive = (presetColor: string) => {
    if (presetColor === defaultChatBarColor && !chatBarColor) return true;
    return chatBarColor.toLowerCase() === presetColor.toLowerCase();
  };

  const hasSavedCustomFont = Boolean(uiFontConfig?.customFontPath);
  const isCustomUiFontSelected = selectedUiFontOption === 'customFile';
  const isCustomPathEmpty = customFontPathDraft.trim().length === 0;
  const currentUiFontDisplayName = uiFontConfig?.displayName || editorFontConfig?.fontFamily || '-';
  const customFontFileName = uiFontConfig?.customFontPath
    ? uiFontConfig.customFontPath.split(/[\\/]/).pop()
    : '';
  const localizedUiFontWarning = uiFontConfig?.warningCode === 'fontUnavailable'
      ? t('settings.basic.editorFont.warningUnavailable')
      : uiFontConfig?.warning;
  const uiFontHint = localizedUiFontWarning
    || (uiFontConfig?.mode === 'named'
      ? t('settings.basic.editorFont.statusFollowEditor', { font: uiFontConfig.fontFamily })
      : (uiFontConfig?.effectiveMode === 'customFile'
        ? t('settings.basic.editorFont.statusCustom', { font: currentUiFontDisplayName })
        : t('settings.basic.editorFont.statusFollowEditor', {
          font: uiFontConfig?.fontFamily || currentUiFontDisplayName,
        })));

  const hasSavedCustomCodeFont = Boolean(codeFontConfig?.customFontPath);
  const isCustomCodeFontSelected = selectedCodeFontOption === 'customFile';
  const isCustomCodePathEmpty = customCodeFontPathDraft.trim().length === 0;
  const currentCodeFontDisplayName = codeFontConfig?.displayName || editorFontConfig?.fontFamily || '-';
  const customCodeFontFileName = codeFontConfig?.customFontPath
    ? codeFontConfig.customFontPath.split(/[\\/]/).pop()
    : '';
  const localizedCodeFontWarning = codeFontConfig?.warningCode === 'fontUnavailable'
    ? t('settings.basic.codeFont.warningUnavailable')
    : codeFontConfig?.warning;
  const codeFontHint = localizedCodeFontWarning
    || (codeFontConfig?.mode === 'named'
      ? t('settings.basic.codeFont.statusFollowEditor', { font: codeFontConfig.fontFamily })
      : (codeFontConfig?.effectiveMode === 'customFile'
        ? t('settings.basic.codeFont.statusCustom', { font: currentCodeFontDisplayName })
        : t('settings.basic.codeFont.statusFollowEditor', {
          font: editorFontConfig?.fontFamily || currentCodeFontDisplayName,
        })));

  const diffThemeOptions: Array<{ value: DiffThemeMode; label: string; desc: string }> = [
    {
      value: 'follow',
      label: t('settings.basic.diffTheme.follow'),
      desc: t('settings.basic.diffTheme.followDesc'),
    },
    {
      value: 'editor',
      label: t('settings.basic.diffTheme.editor'),
      desc: t('settings.basic.diffTheme.editorDesc'),
    },
    {
      value: 'light',
      label: t('settings.basic.diffTheme.light'),
      desc: t('settings.basic.diffTheme.lightDesc'),
    },
    {
      value: 'soft-dark',
      label: t('settings.basic.diffTheme.softDark'),
      desc: t('settings.basic.diffTheme.softDarkDesc'),
    },
  ];

  const languageOptions = [
    { value: FOLLOW_IDEA_LANGUAGE, label: 'settings.basic.language.followIde' },
    { value: 'zh', label: 'settings.basic.language.simplifiedChinese' },
    { value: 'zh-TW', label: 'settings.basic.language.traditionalChinese' },
    { value: 'en', label: 'settings.basic.language.english' },
    { value: 'hi', label: 'settings.basic.language.hindi' },
    { value: 'es', label: 'settings.basic.language.spanish' },
    { value: 'fr', label: 'settings.basic.language.french' },
    { value: 'ja', label: 'settings.basic.language.japanese' },
    { value: 'ru', label: 'settings.basic.language.russian' },
    { value: 'ko', label: 'settings.basic.language.korean' },
    { value: 'pt-BR', label: 'settings.basic.language.portuguese' },
  ];

  const handleLanguageChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const language = event.target.value;
    // Optimistic UI update. Java owns the persisted config and pushes the
    // authoritative state back via applyIdeaLanguageConfig, which is the
    // single writer for localStorage language keys.
    setLanguageSelection(language);

    if (language === FOLLOW_IDEA_LANGUAGE) {
      if (window.sendToJava) {
        window.sendToJava('clear_user_language:');
      }
      return;
    }

    i18n.changeLanguage(language);
    if (window.sendToJava) {
      window.sendToJava(`set_user_language:${JSON.stringify({ language })}`);
    }
  };

  const handleUiFontSelectionChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextSelection = event.target.value;
    setSelectedUiFontOption(nextSelection);

    if (nextSelection === 'customFile') {
      // Only notify backend when a custom font path was previously saved;
      // otherwise the user must first enter/browse a path and click Save.
      if (hasSavedCustomFont) {
        onUiFontSelectionChange(nextSelection);
      }
      return;
    }

    onUiFontSelectionChange(nextSelection);
  };

  const handleSaveCustomUiFontPath = () => {
    onSaveUiFontCustomPath(customFontPathDraft.trim());
  };

  return (
    <div className={styles.tabContent}>
      {/* Card 1: Session layout switcher (Default horizontal tabs vs Vertical collapsible rail) */}
      <div className={styles.themeSection}>
        <div className={styles.fieldHeader}>
          <span className="codicon codicon-layout-sidebar-left" />
          <span className={styles.fieldLabel}>{t('settings.basic.sessionLayout.label')}</span>
        </div>
        <div className={styles.fieldHint}>{t('settings.basic.sessionLayout.description')}</div>
        <div className={styles.sessionLayoutGrid}>
          <button
            type="button"
            className={`${styles.sessionLayoutCard} ${sessionLayout === 'default' ? styles.active : ''}`}
            onClick={() => handleSessionLayoutChange('default')}
          >
            <div className={styles.sessionLayoutCardTop}>
              <span className={styles.sessionLayoutCardTitle}>{t('settings.basic.sessionLayout.default')}</span>
              <span className={styles.sessionLayoutRadio} aria-hidden="true" />
            </div>
            <span className={styles.sessionLayoutCardDesc}>{t('settings.basic.sessionLayout.defaultDesc')}</span>
          </button>
          <button
            type="button"
            className={`${styles.sessionLayoutCard} ${sessionLayout === 'vertical' ? styles.active : ''}`}
            onClick={() => handleSessionLayoutChange('vertical')}
          >
            <div className={styles.sessionLayoutCardTop}>
              <span className={styles.sessionLayoutCardTitle}>{t('settings.basic.sessionLayout.vertical')}</span>
              <span className={styles.sessionLayoutRadio} aria-hidden="true" />
            </div>
            <span className={styles.sessionLayoutCardDesc}>{t('settings.basic.sessionLayout.verticalDesc')}</span>
          </button>
        </div>
      </div>

      {/* Card 2: Theme & Colors (grouped horizontal rows matching design mockup) */}
      <div className={styles.groupCard}>
        <div className={styles.groupCardHeader}>
          <div className={styles.groupCardTitle}>{t('settings.basic.theme.label')}</div>
          <div className={styles.groupCardDesc}>{t('settings.basic.chatBgColor.hint')}</div>
        </div>

        {/* Theme */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>{t('settings.basic.theme.label')}</span>
            <span className={styles.settingRowDesc}>
              {t('settings.basic.theme.system')} / {t('settings.basic.theme.light')} / {t('settings.basic.theme.dark')}
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.pillSelectWrap}>
              <span className={styles.pillSelectLabel}>
                {theme === 'light'
                  ? t('settings.basic.theme.light')
                  : theme === 'dark'
                    ? t('settings.basic.theme.dark')
                    : t('settings.basic.theme.system')}
              </span>
              <select
                className={styles.pillSelectNative}
                aria-label={t('settings.basic.theme.label')}
                value={theme}
                onChange={(e) => onThemeChange(e.target.value as 'light' | 'dark' | 'system')}
              >
                <option value="system">{t('settings.basic.theme.system')}</option>
                <option value="light">{t('settings.basic.theme.light')}</option>
                <option value="dark">{t('settings.basic.theme.dark')}</option>
              </select>
            </div>
          </div>
        </div>

        {/* Language */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>{t('settings.basic.language.label')}</span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.pillSelectWrap}>
              <span className={styles.pillSelectLabel}>
                {t(languageOptions.find((o) => o.value === languageSelection)?.label || languageOptions[0].label)}
              </span>
              <select
                className={styles.pillSelectNative}
                aria-label={t('settings.basic.language.label')}
                value={languageSelection}
                onChange={handleLanguageChange}
              >
                {languageOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.label)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Font size */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>{t('settings.basic.fontSize.label')}</span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.pillSelectWrap}>
              <span className={styles.pillSelectLabel}>
                {t(`settings.basic.fontSize.level${fontSizeLevel}`)}
              </span>
              <select
                className={styles.pillSelectNative}
                aria-label={t('settings.basic.fontSize.label')}
                value={fontSizeLevel}
                onChange={(e) => onFontSizeLevelChange(Number(e.target.value))}
              >
                <option value={1}>{t('settings.basic.fontSize.level1')}</option>
                <option value={2}>{t('settings.basic.fontSize.level2')}</option>
                <option value={3}>{t('settings.basic.fontSize.level3')}</option>
                <option value={4}>{t('settings.basic.fontSize.level4')}</option>
                <option value={5}>{t('settings.basic.fontSize.level5')}</option>
                <option value={6}>{t('settings.basic.fontSize.level6')}</option>
              </select>
            </div>
          </div>
        </div>

        {/* Chat background color */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.chatBgColor.label')}
              <SettingInfoIcon text={t('settings.basic.chatBgColor.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.inlineSwatchGroup}>
              {presets.map((preset) => (
                <div
                  key={preset.color}
                  className={`${styles.colorSwatch} ${isPresetActive(preset.color) ? styles.active : ''}`}
                  onClick={() => handlePresetClick(preset.color)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handlePresetClick(preset.color);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  title={preset.label}
                  aria-label={preset.label}
                >
                  <div className={styles.colorSwatchInner} style={getSwatchStyle(preset.color)} />
                </div>
              ))}
            </div>
            <button
              type="button"
              className={styles.inlineCustomBtn}
              onClick={() => colorInputRef.current?.click()}
            >
              <span className={styles.inlineCustomDot} style={getSwatchStyle(chatBgColor || defaultBgColor)} />
              <span>{t('settings.basic.chatBgColor.custom')}</span>
              <input
                ref={colorInputRef}
                type="color"
                className={styles.colorPickerInput}
                value={chatBgColor || defaultBgColor}
                onChange={handleColorInputChange}
              />
            </button>
            <input
              type="text"
              className={styles.inlineHexInput}
              value={hexInput}
              onChange={handleHexInputChange}
              placeholder="#000000"
              maxLength={7}
            />
          </div>
        </div>

        {/* User message bubble color */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.userMsgColor.label')}
              <SettingInfoIcon text={t('settings.basic.userMsgColor.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.inlineSwatchGroup}>
              {userMsgPresets.map((preset) => (
                <div
                  key={preset.color}
                  className={`${styles.colorSwatch} ${isUserMsgPresetActive(preset.color) ? styles.active : ''}`}
                  onClick={() => handleUserMsgPresetClick(preset.color)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleUserMsgPresetClick(preset.color);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  title={preset.label}
                  aria-label={preset.label}
                >
                  <div className={styles.colorSwatchInner} style={getSwatchStyle(preset.color)} />
                </div>
              ))}
            </div>
            <button
              type="button"
              className={styles.inlineCustomBtn}
              onClick={() => userMsgColorInputRef.current?.click()}
            >
              <span className={styles.inlineCustomDot} style={getSwatchStyle(userMsgColor || defaultUserMsgColor)} />
              <span>{t('settings.basic.userMsgColor.custom')}</span>
              <input
                ref={userMsgColorInputRef}
                type="color"
                className={styles.colorPickerInput}
                value={userMsgColor || defaultUserMsgColor}
                onChange={handleUserMsgColorInputChange}
              />
            </button>
            <input
              type="text"
              className={styles.inlineHexInput}
              value={userMsgHexInput}
              onChange={handleUserMsgHexInputChange}
              placeholder="#000000"
              maxLength={7}
            />
          </div>
        </div>

        {/* Shared chat header and status bar color */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>
              {t('settings.basic.chatBarColor.label')}
              <SettingInfoIcon text={t('settings.basic.chatBarColor.hint')} />
            </span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.inlineSwatchGroup}>
              {chatBarPresets.map((preset) => (
                <div
                  key={preset.color}
                  className={`${styles.colorSwatch} ${isChatBarPresetActive(preset.color) ? styles.active : ''}`}
                  onClick={() => handleChatBarPresetClick(preset.color)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleChatBarPresetClick(preset.color);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  title={preset.label}
                  aria-label={preset.label}
                >
                  <div className={styles.colorSwatchInner} style={getSwatchStyle(preset.color)} />
                </div>
              ))}
            </div>
            <button
              type="button"
              className={styles.inlineCustomBtn}
              onClick={() => chatBarColorInputRef.current?.click()}
            >
              <span className={styles.inlineCustomDot} style={getSwatchStyle(chatBarColor || defaultChatBarColor)} />
              <span>{t('settings.basic.chatBarColor.custom')}</span>
              <input
                ref={chatBarColorInputRef}
                type="color"
                className={styles.colorPickerInput}
                value={chatBarColor || defaultChatBarColor}
                onChange={handleChatBarColorInputChange}
              />
            </button>
            <input
              type="text"
              className={styles.inlineHexInput}
              value={chatBarHexInput}
              onChange={handleChatBarHexInputChange}
              placeholder="#000000"
              maxLength={7}
            />
          </div>
        </div>

        {/* Diff theme */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <span className={styles.settingRowLabel}>{t('settings.basic.diffTheme.label')}</span>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.pillSelectWrap}>
              <span className={styles.pillSelectLabel}>
                {diffThemeOptions.find((o) => o.value === diffTheme)?.label || diffTheme}
              </span>
              <select
                className={styles.pillSelectNative}
                aria-label={t('settings.basic.diffTheme.label')}
                value={diffTheme}
                onChange={(e) => onDiffThemeChange(e.target.value as DiffThemeMode)}
              >
                {diffThemeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Card 3: Fonts */}
      <div className={styles.groupCard}>
        <div className={styles.groupCardHeader}>
          <div className={styles.groupCardTitle}>{t('settings.basic.editorFont.label')} / {t('settings.basic.codeFont.label')}</div>
        </div>

        {/* UI font */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <label className={styles.settingRowLabel} htmlFor={UI_FONT_SELECT_ID}>
              {t('settings.basic.editorFont.label')}
              <SettingInfoIcon text={uiFontHint} />
            </label>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.pillSelectWrap}>
              <span className={styles.pillSelectLabel}>
                {selectedUiFontOption === 'followEditor'
                  ? (uiFontConfig?.fontFamily || t('settings.basic.editorFont.followOption', { font: '-' }))
                  : selectedUiFontOption === 'customFile'
                    ? (customFontFileName || t('settings.basic.editorFont.customOption'))
                    : selectedUiFontOption.replace(/^named:/, '')}
              </span>
              <select
                id={UI_FONT_SELECT_ID}
                aria-label={t('settings.basic.editorFont.label')}
                className={styles.pillSelectNative}
                value={selectedUiFontOption}
                onChange={handleUiFontSelectionChange}
              >
                <option value="followEditor">
                  {t('settings.basic.editorFont.followOption', { font: uiFontConfig?.fontFamily || '-' })}
                </option>
                {uiFontConfig?.mode === 'named' && uiFontConfig.fontFamily && !systemFonts.includes(uiFontConfig.fontFamily) && (
                  <option value={`named:${uiFontConfig.fontFamily}`}>
                    {uiFontConfig.fontFamily}
                  </option>
                )}
                {systemFonts && systemFonts.length > 0 && (
                  <optgroup label={t('settings.basic.editorFont.systemFontsGroup')}>
                    {systemFonts.map((font) => (
                      <option key={`ui-font-${font}`} value={`named:${font}`}>
                        {font}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="customFile">
                  {customFontFileName
                    ? `${t('settings.basic.editorFont.customOption')} / ${customFontFileName}`
                    : t('settings.basic.editorFont.customOption')}
                </option>
              </select>
            </div>
          </div>
        </div>

        {isCustomUiFontSelected && (
          <div className={styles.settingRowBlock}>
            <div className={styles.nodePathInputWrapper}>
              <input
                id={UI_FONT_CUSTOM_PATH_ID}
                type="text"
                className={styles.nodePathInput}
                placeholder={t('settings.basic.editorFont.customPathPlaceholder')}
                value={customFontPathDraft}
                onChange={(event) => setCustomFontPathDraft(event.target.value)}
              />
              <button
                type="button"
                className={styles.saveBtn}
                onClick={onBrowseUiFontFile}
                aria-label={t('settings.basic.editorFont.browse')}
                title={t('settings.basic.editorFont.browse')}
              >
                <span className="codicon codicon-folder-opened" />
              </button>
              <button
                type="button"
                className={styles.saveBtn}
                onClick={handleSaveCustomUiFontPath}
                disabled={isCustomPathEmpty}
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        )}

        {/* Code font */}
        <div className={styles.settingRow}>
          <div className={styles.settingRowMeta}>
            <label className={styles.settingRowLabel} htmlFor={CODE_FONT_SELECT_ID}>
              {t('settings.basic.codeFont.label')}
              <SettingInfoIcon text={codeFontHint} />
            </label>
          </div>
          <div className={styles.settingRowControl}>
            <div className={styles.pillSelectWrap}>
              <span className={styles.pillSelectLabel}>
                {selectedCodeFontOption === 'followEditor'
                  ? (editorFontConfig?.fontFamily || t('settings.basic.codeFont.followOption', { font: '-' }))
                  : selectedCodeFontOption === 'customFile'
                    ? (customCodeFontFileName || t('settings.basic.codeFont.customOption'))
                    : selectedCodeFontOption.replace(/^named:/, '')}
              </span>
              <select
                id={CODE_FONT_SELECT_ID}
                aria-label={t('settings.basic.codeFont.label')}
                className={styles.pillSelectNative}
                value={selectedCodeFontOption}
                onChange={(event) => {
                  const nextSelection = event.target.value;
                  setSelectedCodeFontOption(nextSelection);

                  if (nextSelection.startsWith('named:')) {
                    onCodeFontSelectionChange(nextSelection);
                    return;
                  }

                  if (nextSelection === 'customFile' && hasSavedCustomCodeFont) {
                    onCodeFontSelectionChange(nextSelection);
                    return;
                  }

                  if (nextSelection === 'followEditor') {
                    onCodeFontSelectionChange(nextSelection);
                  }
                }}
              >
                <option value="followEditor">
                  {t('settings.basic.codeFont.followOption', { font: editorFontConfig?.fontFamily || '-' })}
                </option>
                {codeFontConfig?.mode === 'named' && codeFontConfig.fontFamily && !systemFonts.includes(codeFontConfig.fontFamily) && (
                  <option value={`named:${codeFontConfig.fontFamily}`}>
                    {codeFontConfig.fontFamily}
                  </option>
                )}
                {systemFonts && systemFonts.length > 0 && (
                  <optgroup label={t('settings.basic.codeFont.systemFontsGroup')}>
                    {systemFonts.map((font) => (
                      <option key={`code-font-${font}`} value={`named:${font}`}>
                        {font}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="customFile">
                  {customCodeFontFileName
                    ? `${t('settings.basic.codeFont.customOption')} / ${customCodeFontFileName}`
                    : t('settings.basic.codeFont.customOption')}
                </option>
              </select>
            </div>
          </div>
        </div>

        {isCustomCodeFontSelected && (
          <div className={styles.settingRowBlock}>
            <div className={styles.nodePathInputWrapper}>
              <input
                id={CODE_FONT_CUSTOM_PATH_ID}
                type="text"
                className={styles.nodePathInput}
                placeholder={t('settings.basic.codeFont.customPathPlaceholder')}
                value={customCodeFontPathDraft}
                onChange={(event) => setCustomCodeFontPathDraft(event.target.value)}
              />
              <button
                type="button"
                className={styles.saveBtn}
                onClick={onBrowseCodeFontFile}
                aria-label={t('settings.basic.codeFont.browse')}
                title={t('settings.basic.codeFont.browse')}
              >
                <span className="codicon codicon-folder-opened" />
              </button>
              <button
                type="button"
                className={styles.saveBtn}
                onClick={() => onSaveCodeFontCustomPath(customCodeFontPathDraft.trim())}
                disabled={isCustomCodePathEmpty}
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AppearanceTab;
