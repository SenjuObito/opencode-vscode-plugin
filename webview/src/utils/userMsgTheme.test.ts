import { afterEach, describe, expect, it } from 'vitest';
import {
  applyUserMsgThemeColor,
  deriveUserMsgTokens,
  USER_MSG_CSS_VARIABLES,
} from './userMsgTheme';

describe('userMsgTheme', () => {
  afterEach(() => {
    applyUserMsgThemeColor('');
    document.documentElement.removeAttribute('data-theme');
  });

  it('uses curated dark tint tokens for preset colors instead of raw solid hex', () => {
    const tokens = deriveUserMsgTokens('#6E40C9', 'dark');
    expect(tokens.bg).toBe('#231d32');
    expect(tokens.border).toBe('rgba(167, 139, 250, 0.28)');
    expect(tokens.text).toBe('#eceff4');
  });

  it('uses curated soft pastel tint and dark text for light mode presets', () => {
    const tokens = deriveUserMsgTokens('#8250df', 'light');
    expect(tokens.bg).toBe('#f3effc');
    expect(tokens.border).toBe('rgba(130, 80, 223, 0.26)');
    expect(tokens.text).toBe('#1f2328');
  });

  it('derives tinted tokens for arbitrary custom hex colors in both modes', () => {
    const dark = deriveUserMsgTokens('#12ab99', 'dark');
    expect(dark.bg).toMatch(/^#[0-9a-f]{6}$/);
    expect(dark.bg).not.toBe('#12ab99');
    expect(dark.border).toMatch(/^rgba\(/);
    expect(dark.text).toBe('#eceff4');

    const light = deriveUserMsgTokens('#12ab99', 'light');
    expect(light.bg).toMatch(/^#[0-9a-f]{6}$/);
    expect(light.bg).not.toBe('#12ab99');
    expect(light.border).toMatch(/^rgba\(/);
    expect(light.text).toBe('#1f2328');
  });

  it('applies CSS variables based on data-theme attribute', () => {
    document.documentElement.setAttribute('data-theme', 'light');
    applyUserMsgThemeColor('#1a7f37');

    const rootStyle = document.documentElement.style;
    expect(rootStyle.getPropertyValue(USER_MSG_CSS_VARIABLES.bg)).toBe('#edf7f0');
    expect(rootStyle.getPropertyValue(USER_MSG_CSS_VARIABLES.border)).toBe('rgba(26, 127, 55, 0.26)');
    expect(rootStyle.getPropertyValue(USER_MSG_CSS_VARIABLES.text)).toBe('#1f2328');
    expect(rootStyle.getPropertyValue(USER_MSG_CSS_VARIABLES.anchorActive)).toBe('#1a7f37');
    expect(rootStyle.getPropertyValue(USER_MSG_CSS_VARIABLES.anchorActiveGlow)).toBe('rgba(26, 127, 55, 0.24)');
  });

  it('removes every override when cleared or invalid', () => {
    applyUserMsgThemeColor('#6e40c9', 'dark');
    applyUserMsgThemeColor('invalid');

    Object.values(USER_MSG_CSS_VARIABLES).forEach((variable) => {
      expect(document.documentElement.style.getPropertyValue(variable)).toBe('');
    });
  });
});
