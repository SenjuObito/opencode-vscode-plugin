export const CHAT_BAR_COLOR_STORAGE_KEY = 'chatBarColor';

export const CHAT_BAR_CSS_VARIABLES = {
  background: '--color-chat-bars-bg',
  hoverBackground: '--color-chat-bars-hover-bg',
  activeBackground: '--color-chat-bars-active-bg',
  border: '--color-chat-bars-border',
  text: '--color-chat-bars-text',
  mutedText: '--color-chat-bars-muted-text',
  tabActiveBackground: '--color-session-tab-active-bg',
  tabActiveBorder: '--color-session-tab-active-border',
  tabActiveHoverBackground: '--color-session-tab-active-hover-bg',
  tabActiveHoverBorder: '--color-session-tab-active-hover-border',
  tabActiveIcon: '--color-session-tab-active-icon',
  anchorActiveGlow: '--color-message-anchor-active-glow',
} as const;

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const LIGHT_TEXT = '#ffffff';
const DARK_TEXT = '#1f2328';

export type Rgb = [number, number, number];

interface TabActiveTokens {
  bg: string;
  border: string;
  hoverBg: string;
  hoverBorder: string;
  icon: string;
}

const CHAT_BAR_TAB_PRESETS: Record<string, TabActiveTokens> = {
  // Dark bar presets — soft-saturated lifted solid fill + clear matching border
  '#252526': {
    bg: '#2f4562',
    border: 'rgba(116, 166, 245, 0.68)',
    hoverBg: '#375072',
    hoverBorder: 'rgba(134, 180, 250, 0.82)',
    icon: '#74a6f5',
  },
  '#1e3a5f': {
    bg: '#2e588c',
    border: 'rgba(132, 182, 255, 0.72)',
    hoverBg: '#35659f',
    hoverBorder: 'rgba(150, 196, 255, 0.86)',
    icon: '#84b6ff',
  },
  '#263f36': {
    bg: '#2f624e',
    border: 'rgba(84, 214, 140, 0.66)',
    hoverBg: '#37725b',
    hoverBorder: 'rgba(104, 224, 156, 0.82)',
    icon: '#54d68c',
  },
  '#3b3151': {
    bg: '#584482',
    border: 'rgba(182, 154, 255, 0.72)',
    hoverBg: '#644e94',
    hoverBorder: 'rgba(198, 174, 255, 0.86)',
    icon: '#b69aff',
  },
  '#4a3428': {
    bg: '#735036',
    border: 'rgba(244, 188, 88, 0.68)',
    hoverBg: '#845c3f',
    hoverBorder: 'rgba(248, 200, 112, 0.84)',
    icon: '#f4bc58',
  },
  '#3f2b36': {
    bg: '#6a4056',
    border: 'rgba(244, 140, 170, 0.68)',
    hoverBg: '#7a4a63',
    hoverBorder: 'rgba(248, 160, 186, 0.84)',
    icon: '#f48caa',
  },
  '#243b4a': {
    bg: '#2c5f76',
    border: 'rgba(86, 204, 230, 0.70)',
    hoverBg: '#346f89',
    hoverBorder: 'rgba(108, 216, 238, 0.85)',
    icon: '#56cce6',
  },
  '#3b3b3b': {
    bg: '#585c63',
    border: 'rgba(208, 214, 224, 0.58)',
    hoverBg: '#656971',
    hoverBorder: 'rgba(222, 226, 234, 0.74)',
    icon: '#d0d6e0',
  },
  // Light bar presets — clean soft pastel solid fill + crisp matching border
  '#f3f3f3': {
    bg: '#dcebf7',
    border: 'rgba(40, 132, 204, 0.52)',
    hoverBg: '#cee2f3',
    hoverBorder: 'rgba(32, 120, 194, 0.68)',
    icon: '#2884cc',
  },
  '#e5f0fb': {
    bg: '#c8e0f6',
    border: 'rgba(32, 124, 200, 0.54)',
    hoverBg: '#bad7f2',
    hoverBorder: 'rgba(24, 112, 190, 0.70)',
    icon: '#207cc8',
  },
  '#e5f2e9': {
    bg: '#c9e8d3',
    border: 'rgba(38, 144, 74, 0.52)',
    hoverBg: '#bbe0c7',
    hoverBorder: 'rgba(30, 130, 64, 0.68)',
    icon: '#26904a',
  },
  '#eee8f7': {
    bg: '#dfd3f4',
    border: 'rgba(130, 86, 214, 0.52)',
    hoverBg: '#d4c4ef',
    hoverBorder: 'rgba(116, 72, 204, 0.68)',
    icon: '#8256d6',
  },
  '#f6ebe3': {
    bg: '#edd6c4',
    border: 'rgba(182, 110, 54, 0.52)',
    hoverBg: '#e6cab4',
    hoverBorder: 'rgba(168, 98, 44, 0.68)',
    icon: '#b66e36',
  },
  '#f7e8ee': {
    bg: '#f0d2df',
    border: 'rgba(190, 74, 116, 0.52)',
    hoverBg: '#e9c4d4',
    hoverBorder: 'rgba(176, 62, 104, 0.68)',
    icon: '#be4a74',
  },
  '#e4f1f3': {
    bg: '#cde7ec',
    border: 'rgba(26, 144, 160, 0.55)',
    hoverBg: '#bfe0e6',
    hoverBorder: 'rgba(20, 128, 144, 0.70)',
    icon: '#1a90a0',
  },
  '#e8e8e8': {
    bg: '#d7dade',
    border: 'rgba(78, 86, 98, 0.48)',
    hoverBg: '#cccfd4',
    hoverBorder: 'rgba(64, 72, 84, 0.64)',
    icon: '#4e5662',
  },
};

export function isValidHexColor(color: string): boolean {
  return HEX_COLOR_PATTERN.test(color);
}

export function hexToRgb(color: string): Rgb {
  return [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16),
  ];
}

export function rgbToHex([red, green, blue]: Rgb): string {
  return `#${[red, green, blue]
    .map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function mixColors(base: string, overlay: string, overlayRatio: number): string {
  const baseRgb = hexToRgb(base);
  const overlayRgb = hexToRgb(overlay);
  return rgbToHex(baseRgb.map((channel, index) => (
    channel * (1 - overlayRatio) + overlayRgb[index] * overlayRatio
  )) as Rgb);
}

export function rgbaFromHex(color: string, alpha: number): string {
  const [red, green, blue] = hexToRgb(color);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function relativeLuminance(color: string): number {
  const channels = hexToRgb(color).map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(first: string, second: string): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

function getReadableTextColor(background: string): string {
  return contrastRatio(background, LIGHT_TEXT) >= contrastRatio(background, DARK_TEXT)
    ? LIGHT_TEXT
    : DARK_TEXT;
}

function deriveTabActiveTokens(normalizedColor: string, textColor: string): TabActiveTokens {
  const preset = CHAT_BAR_TAB_PRESETS[normalizedColor];
  if (preset) {
    return preset;
  }

  const isDarkBar = textColor === LIGHT_TEXT;
  if (isDarkBar) {
    const bg = mixColors(normalizedColor, LIGHT_TEXT, 0.16);
    const hoverBg = mixColors(normalizedColor, LIGHT_TEXT, 0.22);
    const lifted = mixColors(normalizedColor, LIGHT_TEXT, 0.50);
    return {
      bg,
      border: rgbaFromHex(lifted, 0.68),
      hoverBg,
      hoverBorder: rgbaFromHex(lifted, 0.84),
      icon: lifted,
    };
  }

  const bg = mixColors(normalizedColor, DARK_TEXT, 0.10);
  const hoverBg = mixColors(normalizedColor, DARK_TEXT, 0.15);
  const deepened = mixColors(normalizedColor, DARK_TEXT, 0.45);
  return {
    bg,
    border: rgbaFromHex(deepened, 0.52),
    hoverBg,
    hoverBorder: rgbaFromHex(deepened, 0.68),
    icon: deepened,
  };
}

export function applyChatBarThemeColor(color: string, root: HTMLElement = document.documentElement): void {
  if (!isValidHexColor(color)) {
    Object.values(CHAT_BAR_CSS_VARIABLES).forEach((variable) => {
      root.style.removeProperty(variable);
    });
    return;
  }

  const normalizedColor = color.toLowerCase();
  const textColor = getReadableTextColor(normalizedColor);
  const tabTokens = deriveTabActiveTokens(normalizedColor, textColor);

  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.background, normalizedColor);
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.hoverBackground, mixColors(normalizedColor, textColor, 0.08));
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.activeBackground, mixColors(normalizedColor, textColor, 0.14));
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.border, mixColors(normalizedColor, textColor, 0.24));
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.text, textColor);
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.mutedText, mixColors(normalizedColor, textColor, 0.72));
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.tabActiveBackground, tabTokens.bg);
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.tabActiveBorder, tabTokens.border);
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.tabActiveHoverBackground, tabTokens.hoverBg);
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.tabActiveHoverBorder, tabTokens.hoverBorder);
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.tabActiveIcon, tabTokens.icon);
  root.style.setProperty(CHAT_BAR_CSS_VARIABLES.anchorActiveGlow, rgbaFromHex(tabTokens.icon, 0.24));
}
