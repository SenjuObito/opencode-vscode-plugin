import { useCallback, useState } from 'react';

const BANNER_DISMISSED_KEY = 'opencode.openSourceBannerDismissed';

/**
 * Whether the open-source promo banner above the composer should be shown.
 * Dismissal is persisted so the banner does not come back on every reload.
 */
export function useOpenSourceBannerState() {
  const [showOpenSourceBanner, setShowOpenSourceBanner] = useState(() => {
    try {
      return !window.localStorage.getItem(BANNER_DISMISSED_KEY);
    } catch {
      return true;
    }
  });

  const handleDismissOpenSourceBanner = useCallback(() => {
    try {
      window.localStorage.setItem(BANNER_DISMISSED_KEY, 'true');
    } catch {
      // Storage may be unavailable; still hide it for this session.
    }
    setShowOpenSourceBanner(false);
  }, []);

  return {
    showOpenSourceBanner,
    handleDismissOpenSourceBanner,
  };
}
