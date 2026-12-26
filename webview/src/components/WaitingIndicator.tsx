import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

interface WaitingIndicatorProps {
  size?: number;
  /** Loading start timestamp (ms), used to maintain continuous timing across view switches */
  startTime?: number;
}

export const WaitingIndicator = ({ size: _size = 18, startTime }: WaitingIndicatorProps) => {
  const { t } = useTranslation();
  const [dotCount, setDotCount] = useState(1);
  const [elapsedSeconds, setElapsedSeconds] = useState(() => {
    // If a start time is provided, calculate the elapsed seconds
    if (startTime) {
      return Math.floor((Date.now() - startTime) / 1000);
    }
    return 0;
  });

  // Ellipsis animation
  useEffect(() => {
    const timer = setInterval(() => {
      setDotCount(prev => (prev % 3) + 1);
    }, 500);
    return () => clearInterval(timer);
  }, []);

  // Timer: track elapsed seconds for the current thinking round
  useEffect(() => {
    const timer = setInterval(() => {
      if (startTime) {
        // Calculate from the externally provided start time to avoid reset on view switches
        setElapsedSeconds(Math.floor((Date.now() - startTime) / 1000));
      } else {
        setElapsedSeconds(prev => prev + 1);
      }
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, [startTime]);

  const dots = '.'.repeat(dotCount);

  const formatCompactElapsed = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  const fullElapsedTitle = t('chat.elapsedTime', {
    time: elapsedSeconds < 60
      ? `${elapsedSeconds} ${t('common.seconds')}`
      : t('chat.minutesAndSeconds', { minutes: Math.floor(elapsedSeconds / 60), seconds: elapsedSeconds % 60 }),
  });

  return (
    <div className="waiting-indicator" role="status" aria-live="polite" data-tooltip={fullElapsedTitle}>
      <span className="waiting-text">
        {t('chat.generatingResponse')}<span className="waiting-dots">{dots}</span>
      </span>
      <span className="waiting-elapsed">{formatCompactElapsed(elapsedSeconds)}</span>
    </div>
  );
};

export default WaitingIndicator;

