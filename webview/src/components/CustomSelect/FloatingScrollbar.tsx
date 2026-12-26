import React, { useEffect, useRef, useState } from 'react';
import './CustomSelect.css';

interface FloatingScrollbarProps {
  /** Ref to the scrollable element (whose native scrollbar is hidden). */
  targetRef: React.RefObject<HTMLElement | null>;
}

/**
 * 0px-gutter floating translucent pill scrollbar that only appears while scrolling.
 * Place inside a `position: relative` wrapper alongside the scrollable element.
 */
export const FloatingScrollbar: React.FC<FloatingScrollbarProps> = ({ targetRef }) => {
  const [visible, setVisible] = useState(false);
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const el = targetRef.current;
    if (!el) return;

    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const updateFromEl = (scrollEl: HTMLElement) => {
      if (scrollEl.scrollHeight <= scrollEl.clientHeight + 1) {
        setThumb(null);
        return;
      }
      const trackHeight = Math.max(0, scrollEl.clientHeight - 8);
      const ratio = scrollEl.clientHeight / scrollEl.scrollHeight;
      const height = Math.max(24, trackHeight * ratio);
      const maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
      const top = maxScroll > 0 ? (scrollEl.scrollTop / maxScroll) * (trackHeight - height) : 0;
      setThumb({ top, height });
      setVisible(true);
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        setVisible(false);
        timerRef.current = null;
      }, 700);
    };

    const handleScroll = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (target === el || el.contains(target) || target.contains(el)) {
        updateFromEl(target);
      }
    };

    document.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      clearTimer();
      document.removeEventListener('scroll', handleScroll, { capture: true });
    };
  }, [targetRef]);

  if (!thumb) return null;

  return (
    <div className={`cc-custom-select-scrollbar${visible ? ' is-visible' : ''}`} aria-hidden="true">
      <div
        className="cc-custom-select-scrollbar-thumb"
        style={{ top: `${thumb.top}px`, height: `${thumb.height}px` }}
      />
    </div>
  );
};
