import { memo } from 'react';
import type { TFunction } from 'i18next';

import { BlinkingLogo } from '../BlinkingLogo';
import { AnimatedText } from '../AnimatedText';

/*
 * 布局交给 welcome.less（.welcome-screen / .welcome-logo-container /
 * .welcome-heading-group / .welcome-starters / .welcome-starter-pill）。
 * 图标保持项目原有 BlinkingLogo 不做改动。
 */
export interface WelcomeScreenProps {
  /** Runtime CLI provider (opencode); welcome logo follows the CLI */
  currentProvider: string;
  t: TFunction;
  /** 点击 welcome 页的 provider 标识时切换供应商 */
  onProviderChange?: (providerId: string) => void;
  /** 点击快捷起手胶囊时将提示词回填到输入框 */
  onStarterSelect?: (prompt: string) => void;
}

interface StarterItem {
  id: string;
  dotClass: string;
  labelKey: string;
  defaultLabel: string;
  promptKey: string;
  defaultPrompt: string;
}

const STARTER_ITEMS: StarterItem[] = [
  {
    id: 'explain',
    dotClass: 'welcome-starter-dot--blue',
    labelKey: 'chat.welcomeStarterExplain',
    defaultLabel: 'Explain code',
    promptKey: 'chat.welcomeStarterExplainPrompt',
    defaultPrompt: 'Explain the core logic and call flow of the currently open file.',
  },
  {
    id: 'debug',
    dotClass: 'welcome-starter-dot--amber',
    labelKey: 'chat.welcomeStarterDebug',
    defaultLabel: 'Debug issue',
    promptKey: 'chat.welcomeStarterDebugPrompt',
    defaultPrompt: 'Help me investigate and fix this issue: ',
  },
  {
    id: 'test',
    dotClass: 'welcome-starter-dot--green',
    labelKey: 'chat.welcomeStarterTest',
    defaultLabel: 'Write tests',
    promptKey: 'chat.welcomeStarterTestPrompt',
    defaultPrompt: 'Add unit tests for the recent changes and run them to verify.',
  },
  {
    id: 'review',
    dotClass: 'welcome-starter-dot--indigo',
    labelKey: 'chat.welcomeStarterReview',
    defaultLabel: 'Code review',
    promptKey: 'chat.welcomeStarterReviewPrompt',
    defaultPrompt: 'Review the current code for potential issues and improvement suggestions.',
  },
];

export const WelcomeScreen = memo(function WelcomeScreen({
  currentProvider,
  t,
  onStarterSelect,
}: WelcomeScreenProps): React.ReactElement {
  // opencode-only: the claude / codex / grok / kimi / pi labels were removed.
  const providerLabels: Record<string, string> = {
    opencode: t('providers.opencode.label'),
  };

  return (
    <div className="welcome-screen">
      <div className="welcome-logo-container">
        <BlinkingLogo provider={currentProvider} />
      </div>
      <div className="welcome-heading-group">
        <div className="welcome-text-container">
          <AnimatedText text={t('chat.sendMessage', { provider: providerLabels[currentProvider] ?? currentProvider })} />
        </div>
        <div className="welcome-subtitle">
          {t('chat.welcomeSubtitle', { defaultValue: 'Pick a quick starter below, or type your request directly' })}
        </div>
      </div>
      <div className="welcome-starters">
        {STARTER_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="welcome-starter-pill"
            onClick={() => onStarterSelect?.(t(item.promptKey, { defaultValue: item.defaultPrompt }))}
          >
            <span className={`welcome-starter-dot ${item.dotClass}`} aria-hidden="true" />
            <span>{t(item.labelKey, { defaultValue: item.defaultLabel })}</span>
          </button>
        ))}
      </div>
    </div>
  );
});
