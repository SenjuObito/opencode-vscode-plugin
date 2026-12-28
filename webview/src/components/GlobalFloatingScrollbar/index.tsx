import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getElementViewportRect } from '../../utils/viewport';
import './style.css';

interface AxisThumb {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface BarState {
  key: string;
  vertical: AxisThumb | null;
  horizontal: AxisThumb | null;
  visible: boolean;
}

const THICKNESS = 4;
const INSET = 3;
const END_PAD = 4;
const MIN_THUMB = 24;
const HIDE_DELAY_MS = 700;

function computeAxisThumbs(el: HTMLElement): { vertical: AxisThumb | null; horizontal: AxisThumb | null } {
  const rect = getElementViewportRect(el);
  if (rect.width <= 0 || rect.height <= 0) {
    return { vertical: null, horizontal: null };
  }

  let vertical: AxisThumb | null = null;
  if (el.scrollHeight > el.clientHeight + 1) {
    const trackLen = Math.max(0, rect.height - END_PAD * 2);
    if (trackLen > 8) {
      const ratio = el.clientHeight / el.scrollHeight;
      const thumbLen = Math.min(trackLen, Math.max(MIN_THUMB, trackLen * ratio));
      const maxScroll = el.scrollHeight - el.clientHeight;
      const offset = maxScroll > 0 ? (el.scrollTop / maxScroll) * (trackLen - thumbLen) : 0;
      vertical = {
        left: rect.right - INSET - THICKNESS,
        top: rect.top + END_PAD + offset,
        width: THICKNESS,
        height: thumbLen,
      };
    }
  }

  let horizontal: AxisThumb | null = null;
  if (el.scrollWidth > el.clientWidth + 1) {
    const trackLen = Math.max(0, rect.width - END_PAD * 2);
    if (trackLen > 8) {
      const ratio = el.clientWidth / el.scrollWidth;
      const thumbLen = Math.min(trackLen, Math.max(MIN_THUMB, trackLen * ratio));
      const maxScroll = el.scrollWidth - el.clientWidth;
      const offset = maxScroll > 0 ? (el.scrollLeft / maxScroll) * (trackLen - thumbLen) : 0;
      horizontal = {
        left: rect.left + END_PAD + offset,
        top: rect.bottom - INSET - THICKNESS,
        width: thumbLen,
        height: THICKNESS,
      };
    }
  }

  return { vertical, horizontal };
}

function shouldSkip(target: HTMLElement): boolean {
  if (target.closest('.tt-dashboard')) return true;
  if (target.classList.contains('cc-custom-select-menu')) return true;
  return false;
}

/**
 * Global 0px-gutter floating scrollbar overlay that follows the active theme
 * (`--scrollbar-thumb`) and only appears while scrolling.
 */
export const GlobalFloatingScrollbar: React.FC = () => {
  const [bars, setBars] = useState<BarState[]>([]);
  const entriesRef = useRef<Map<HTMLElement, { key: string; state: BarState; hideTimer: number | null; removeTimer: number | null }>>(
    new Map(),
  );
  const nextIdRef = useRef(0);

  useEffect(() => {
    const entries = entriesRef.current;

    const flush = () => {
      setBars(Array.from(entries.values(), (entry) => entry.state));
    };

    const clearTimers = (entry: { hideTimer: number | null; removeTimer: number | null }) => {
      if (entry.hideTimer !== null) {
        window.clearTimeout(entry.hideTimer);
        entry.hideTimer = null;
      }
      if (entry.removeTimer !== null) {
        window.clearTimeout(entry.removeTimer);
        entry.removeTimer = null;
      }
    };

    const handleScroll = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (shouldSkip(target)) return;

      const { vertical, horizontal } = computeAxisThumbs(target);
      if (!vertical && !horizontal) return;

      let entry = entries.get(target);
      if (!entry) {
        const key = `gfs-${nextIdRef.current++}`;
        entry = {
          key,
          state: { key, vertical, horizontal, visible: true },
          hideTimer: null,
          removeTimer: null,
        };
        entries.set(target, entry);
      } else {
        entry.state = { key: entry.key, vertical, horizontal, visible: true };
      }

      clearTimers(entry);
      const currentEntry = entry;
      currentEntry.hideTimer = window.setTimeout(() => {
        currentEntry.state = { ...currentEntry.state, visible: false };
        flush();
        currentEntry.removeTimer = window.setTimeout(() => {
          entries.delete(target);
          flush();
        }, 260);
      }, HIDE_DELAY_MS);

      flush();
    };

    document.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', handleScroll, { capture: true });
      for (const entry of entries.values()) {
        clearTimers(entry);
      }
      entries.clear();
    };
  }, []);

  if (bars.length === 0) return null;

  return createPortal(
    <>
      {bars.map((bar) => (
        <React.Fragment key={bar.key}>
          {bar.vertical && (
            <div
              className={`cc-global-floating-scrollbar-track${bar.visible ? ' is-visible' : ''}`}
              style={{
                left: `${bar.vertical.left}px`,
                top: `${bar.vertical.top}px`,
                width: `${bar.vertical.width}px`,
                height: `${bar.vertical.height}px`,
              }}
              aria-hidden="true"
            >
              <div
                className="cc-global-floating-scrollbar-thumb"
                style={{ width: '100%', height: '100%' }}
              />
            </div>
          )}
          {bar.horizontal && (
            <div
              className={`cc-global-floating-scrollbar-track${bar.visible ? ' is-visible' : ''}`}
              style={{
                left: `${bar.horizontal.left}px`,
                top: `${bar.horizontal.top}px`,
                width: `${bar.horizontal.width}px`,
                height: `${bar.horizontal.height}px`,
              }}
              aria-hidden="true"
            >
              <div
                className="cc-global-floating-scrollbar-thumb"
                style={{ width: '100%', height: '100%' }}
              />
            </div>
          )}
        </React.Fragment>
      ))}
    </>,
    document.body,
  );
};
