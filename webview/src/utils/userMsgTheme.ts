import { isValidHexColor, mixColors, rgbaFromHex } from './chatBarTheme';

export const USER_MSG_CSS_VARIABLES = {
  bg: '--color-message-user-bg',
  border: '--color-message-user-border',
  text: '--color-message-user-text',
  codeBg: '--color-message-user-code-bg',
  codeBorder: '--color-message-user-code-border',
  anchorActive: '--color-message-anchor-active',
  anchorActiveGlow: '--color-message-anchor-active-glow',
} as const;

type ThemeMode = 'light' | 'dark';

interface UserMsgTokens {
  bg: string;
  border: string;
  text: string;
  codeBg: string;
  codeBorder: string;
  anchorActive: string;
  anchorActiveGlow: string;
}

const DARK_TEXT = '#eceff4';
const DARK_BASE = '#1e1e1e';
const DARK_CODE_BG = 'rgba(255, 255, 255, 0.08)';
const DARK_CODE_BORDER = 'rgba(255, 255, 255, 0.12)';

const LIGHT_TEXT = '#1f2328';
const LIGHT_BASE = '#ffffff';
const LIGHT_CODE_BG = 'rgba(0, 0, 0, 0.055)';
const LIGHT_CODE_BORDER = 'rgba(0, 0, 0, 0.10)';

// Exact curated tokens matching the dark-mode default blue tinted card aesthetic
const DARK_USER_MSG_PRESETS: Record<string, { bg: string; border: string; anchor: string }> = {
  '#005fb8': { bg: '#1b2230', border: 'rgba(130, 165, 255, 0.24)', anchor: '#82a5ff' }, // Default Blue
  '#1a7f37': { bg: '#192720', border: 'rgba(74, 210, 128, 0.26)', anchor: '#4ad280' },  // Green
  '#6e40c9': { bg: '#231d32', border: 'rgba(167, 139, 250, 0.28)', anchor: '#a78bfa' }, // Purple
  '#9a6700': { bg: '#292319', border: 'rgba(245, 185, 72, 0.26)', anchor: '#f5b948' },  // Amber
  '#cf222e': { bg: '#2b1c1f', border: 'rgba(248, 113, 125, 0.26)', anchor: '#f8717d' }, // Red
  '#0e6b8a': { bg: '#18252a', border: 'rgba(72, 196, 224, 0.26)', anchor: '#48c4e0' },  // Teal
  '#6b4c9a': { bg: '#241e2e', border: 'rgba(196, 148, 250, 0.28)', anchor: '#c494fa' }, // Violet
  '#4a5568': { bg: '#24262b', border: 'rgba(160, 174, 192, 0.28)', anchor: '#a0aec0' }, // Gray
};

// Exact curated tokens for light-mode soft pastel tinted card + matching border + dark text
const LIGHT_USER_MSG_PRESETS: Record<string, { bg: string; border: string }> = {
  '#0078d4': { bg: '#edf5fc', border: 'rgba(0, 120, 212, 0.26)' },   // Default Blue
  '#1a7f37': { bg: '#edf7f0', border: 'rgba(26, 127, 55, 0.26)' },   // Green
  '#8250df': { bg: '#f3effc', border: 'rgba(130, 80, 223, 0.26)' },  // Purple
  '#bf8700': { bg: '#fbf5e6', border: 'rgba(191, 135, 0, 0.28)' },   // Amber
  '#cf222e': { bg: '#fbeeee', border: 'rgba(207, 34, 46, 0.26)' },   // Red
  '#0e8a9a': { bg: '#ebf6f8', border: 'rgba(14, 138, 154, 0.26)' },  // Teal
  '#7c5cbf': { bg: '#f2eef9', border: 'rgba(124, 92, 191, 0.26)' },  // Violet
  '#57606a': { bg: '#f0f2f4', border: 'rgba(87, 96, 106, 0.26)' },   // Gray
};

export function resolveEffectiveTheme(root: HTMLElement = document.documentElement): ThemeMode {
  return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function deriveUserMsgTokens(color: string, mode: ThemeMode): UserMsgTokens {
  const normalized = color.toLowerCase();
  if (mode === 'light') {
    const preset = LIGHT_USER_MSG_PRESETS[normalized];
    if (preset) {
      return {
        bg: preset.bg,
        border: preset.border,
        text: LIGHT_TEXT,
        codeBg: LIGHT_CODE_BG,
        codeBorder: LIGHT_CODE_BORDER,
        anchorActive: normalized,
        anchorActiveGlow: rgbaFromHex(normalized, 0.24),
      };
    }
    return {
      bg: mixColors(LIGHT_BASE, normalized, 0.08),
      border: rgbaFromHex(normalized, 0.26),
      text: LIGHT_TEXT,
      codeBg: LIGHT_CODE_BG,
      codeBorder: LIGHT_CODE_BORDER,
      anchorActive: normalized,
      anchorActiveGlow: rgbaFromHex(normalized, 0.24),
    };
  }

  const preset = DARK_USER_MSG_PRESETS[normalized];
  if (preset) {
    return {
      bg: preset.bg,
      border: preset.border,
      text: DARK_TEXT,
      codeBg: DARK_CODE_BG,
      codeBorder: DARK_CODE_BORDER,
      anchorActive: preset.anchor,
      anchorActiveGlow: rgbaFromHex(preset.anchor, 0.24),
    };
  }

  const liftedBorder = mixColors(normalized, '#ffffff', 0.42);
  return {
    bg: mixColors(DARK_BASE, normalized, 0.18),
    border: rgbaFromHex(liftedBorder, 0.26),
    text: DARK_TEXT,
    codeBg: DARK_CODE_BG,
    codeBorder: DARK_CODE_BORDER,
    anchorActive: liftedBorder,
    anchorActiveGlow: rgbaFromHex(liftedBorder, 0.24),
  };
}

export function applyUserMsgThemeColor(
  color: string,
  mode?: ThemeMode,
  root: HTMLElement = document.documentElement,
): void {
  if (!isValidHexColor(color)) {
    Object.values(USER_MSG_CSS_VARIABLES).forEach((variable) => {
      root.style.removeProperty(variable);
    });
    return;
  }

  const effectiveMode = mode ?? resolveEffectiveTheme(root);
  const tokens = deriveUserMsgTokens(color, effectiveMode);

  root.style.setProperty(USER_MSG_CSS_VARIABLES.bg, tokens.bg);
  root.style.setProperty(USER_MSG_CSS_VARIABLES.border, tokens.border);
  root.style.setProperty(USER_MSG_CSS_VARIABLES.text, tokens.text);
  root.style.setProperty(USER_MSG_CSS_VARIABLES.codeBg, tokens.codeBg);
  root.style.setProperty(USER_MSG_CSS_VARIABLES.codeBorder, tokens.codeBorder);
  root.style.setProperty(USER_MSG_CSS_VARIABLES.anchorActive, tokens.anchorActive);
  root.style.setProperty(USER_MSG_CSS_VARIABLES.anchorActiveGlow, tokens.anchorActiveGlow);
}
