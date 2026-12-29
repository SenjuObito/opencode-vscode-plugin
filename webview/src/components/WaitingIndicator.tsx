import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

interface WaitingIndicatorProps {
  size?: number;
  /** Loading start timestamp (ms), used to maintain continuous timing across view switches */
  startTime?: number;
}

function computeElapsedSeconds(startTime: number): number {
  return Math.max(0, Math.floor((Date.now() - startTime) / 1000));
}

export const WaitingIndicator = ({ size: _size = 18, startTime }: WaitingIndicatorProps) => {
  const { t } = useTranslation();
  const [dotCount, setDotCount] = useState(1);
  const validStartTime =
    typeof startTime === 'number' && Number.isFinite(startTime) && startTime > 0
      ? startTime
      : null;
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(() => (
    validStartTime !== null ? computeElapsedSeconds(validStartTime) : null
  ));

  // Ellipsis animation
  useEffect(() => {
    const timer = setInterval(() => {
      setDotCount(prev => (prev % 3) + 1);
    }, 500);
    return () => clearInterval(timer);
  }, []);

  // Timer: derive elapsed seconds strictly from the authoritative start timestamp.
  useEffect(() => {
    if (validStartTime === null) {
      setElapsedSeconds(null);
      return;
    }
    setElapsedSeconds(computeElapsedSeconds(validStartTime));
    const timer = setInterval(() => {
      setElapsedSeconds(computeElapsedSeconds(validStartTime));
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, [validStartTime]);

  const dots = '.'.repeat(dotCount);

  const formatCompactElapsed = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  const fullElapsedTitle = elapsedSeconds !== null
    ? t('chat.elapsedTime', {
      time: elapsedSeconds < 60
        ? `${elapsedSeconds} ${t('common.seconds')}`
        : t('chat.minutesAndSeconds', { minutes: Math.floor(elapsedSeconds / 60), seconds: elapsedSeconds % 60 }),
    })
    : undefined;

  return (
    <div className="waiting-indicator" role="status" aria-live="polite" data-tooltip={fullElapsedTitle}>
      <span className="waiting-text">
        {t('chat.generatingResponse')}<span className="waiting-dots">{dots}</span>
      </span>
      {elapsedSeconds !== null && (
        <span className="waiting-elapsed">{formatCompactElapsed(elapsedSeconds)}</span>
      )}
    </div>
  );
};

export default WaitingIndicator;

