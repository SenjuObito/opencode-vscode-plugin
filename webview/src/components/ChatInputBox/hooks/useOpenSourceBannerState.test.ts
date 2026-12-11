import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useOpenSourceBannerState } from './useOpenSourceBannerState';

const DISMISSED_KEY = 'opencode.openSourceBannerDismissed';

describe('useOpenSourceBannerState', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('shows the banner by default', () => {
    const { result } = renderHook(() => useOpenSourceBannerState());
    expect(result.current.showOpenSourceBanner).toBe(true);
  });

  it('hides the banner and persists the dismissal', () => {
    const { result } = renderHook(() => useOpenSourceBannerState());

    act(() => {
      result.current.handleDismissOpenSourceBanner();
    });

    expect(result.current.showOpenSourceBanner).toBe(false);
    expect(window.localStorage.getItem(DISMISSED_KEY)).toBe('true');
  });

  it('stays hidden on the next mount after dismissal', () => {
    window.localStorage.setItem(DISMISSED_KEY, 'true');
    const { result } = renderHook(() => useOpenSourceBannerState());
    expect(result.current.showOpenSourceBanner).toBe(false);
  });
});
