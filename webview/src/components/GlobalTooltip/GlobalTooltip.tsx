import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type TooltipPlacement = 'bottom' | 'top';

interface TooltipState {
  text: string;
  target: HTMLElement;
  placement: TooltipPlacement;
  top: number;
  left: number;
  arrowLeft: number;
  visible: boolean;
}

const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 8;
const ARROW_HALF = 5;
const SHOW_DELAY_MS = 180;

/**
 * Find the closest ancestor element carrying a non-empty `data-tooltip` or `title`.
 */
function findTooltipTarget(start: EventTarget | null): HTMLElement | null {
  let el: HTMLElement | null = start instanceof HTMLElement
    ? start
    : start instanceof Node
      ? start.parentElement
      : null;

  while (el && el !== document.body && el !== document.documentElement) {
    const customText = el.getAttribute('data-tooltip');
    if (customText && customText.trim().length > 0) {
      return el;
    }
    const nativeTitle = el.getAttribute('title');
    if (nativeTitle && nativeTitle.trim().length > 0) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

/**
 * Global unified tooltip matching the header button tooltip style (`mixins.less`):
 * - Uses `var(--bg-elevated)`, `var(--text-secondary)`, `padding: 4px 8px`, `border-radius: 4px`, `font-size: 12px`, `box-shadow: var(--shadow-md)`
 * - Intercepts both `data-tooltip` and native `title` so OS/browser tooltips never appear
 * - Rendered in a portal so it is never clipped by overflow: hidden / auto containers
 * - Automatically flips top/bottom and clamps horizontally inside the viewport
 */
export const GlobalTooltip = () => {
  const [state, setState] = useState<TooltipState | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const activeTargetRef = useRef<HTMLElement | null>(null);
  const stashedTitlesRef = useRef<WeakMap<HTMLElement, string>>(new WeakMap());
  const showTimerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  };

  const restoreTitle = (el: HTMLElement | null) => {
    if (!el) return;
    const saved = stashedTitlesRef.current.get(el);
    if (saved !== undefined) {
      if (!el.hasAttribute('title')) {
        el.setAttribute('title', saved);
      }
      stashedTitlesRef.current.delete(el);
    }
  };

  const stashTitle = (el: HTMLElement): string => {
    const customText = el.getAttribute('data-tooltip');
    if (customText && customText.trim().length > 0) {
      return customText;
    }
    const saved = stashedTitlesRef.current.get(el);
    if (saved !== undefined) {
      return saved;
    }
    const nativeTitle = el.getAttribute('title');
    if (nativeTitle && nativeTitle.trim().length > 0) {
      stashedTitlesRef.current.set(el, nativeTitle);
      el.removeAttribute('title');
      return nativeTitle;
    }
    return '';
  };

  const hide = () => {
    clearTimer();
    restoreTitle(activeTargetRef.current);
    activeTargetRef.current = null;
    setState(null);
  };

  useEffect(() => {
    const scheduleShow = (target: HTMLElement) => {
      if (activeTargetRef.current === target) return;

      // Restore previous target's title before switching
      restoreTitle(activeTargetRef.current);
      clearTimer();

      const text = stashTitle(target);
      if (!text) {
        activeTargetRef.current = null;
        setState(null);
        return;
      }

      activeTargetRef.current = target;
      const preferredAttr = target.getAttribute('data-tooltip-pos');
      const rect = target.getBoundingClientRect();
      const defaultPlacement: TooltipPlacement =
        preferredAttr === 'top' || preferredAttr === 'bottom'
          ? preferredAttr
          : rect.top > window.innerHeight * 0.55
            ? 'top'
            : 'bottom';

      showTimerRef.current = window.setTimeout(() => {
        if (activeTargetRef.current !== target || !target.isConnected) return;
        setState({
          text,
          target,
          placement: defaultPlacement,
          top: -9999,
          left: -9999,
          arrowLeft: 0,
          visible: false,
        });
      }, SHOW_DELAY_MS);
    };

    const handleMouseOver = (e: MouseEvent) => {
      const target = findTooltipTarget(e.target);
      if (!target) {
        if (activeTargetRef.current) hide();
        return;
      }
      scheduleShow(target);
    };

    const handleMouseOut = (e: MouseEvent) => {
      const current = activeTargetRef.current;
      if (!current) return;
      const related = e.relatedTarget as Node | null;
      if (related && current.contains(related)) return;
      hide();
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = findTooltipTarget(e.target);
      if (!target) return;
      // Only show tooltip for keyboard focus-visible to avoid sticky tooltips after mouse clicks
      try {
        if (!target.matches(':focus-visible')) return;
      } catch {
        return;
      }
      scheduleShow(target);
    };

    const handleFocusOut = () => {
      hide();
    };

    const handleDismiss = () => {
      if (activeTargetRef.current || showTimerRef.current !== null) {
        hide();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleDismiss();
    };

    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('mouseout', handleMouseOut, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    document.addEventListener('mousedown', handleDismiss, true);
    document.addEventListener('scroll', handleDismiss, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleDismiss);

    return () => {
      clearTimer();
      restoreTitle(activeTargetRef.current);
      document.removeEventListener('mouseover', handleMouseOver, true);
      document.removeEventListener('mouseout', handleMouseOut, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      document.removeEventListener('mousedown', handleDismiss, true);
      document.removeEventListener('scroll', handleDismiss, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleDismiss);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!state || state.visible || !tooltipRef.current) return;
    const { target } = state;
    if (!target.isConnected) {
      setState(null);
      return;
    }

    const triggerRect = target.getBoundingClientRect();
    const tipRect = tooltipRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let placement = state.placement;
    if (placement === 'bottom' && triggerRect.bottom + TRIGGER_GAP + tipRect.height > vh - VIEWPORT_MARGIN) {
      if (triggerRect.top - TRIGGER_GAP - tipRect.height >= VIEWPORT_MARGIN) {
        placement = 'top';
      }
    } else if (placement === 'top' && triggerRect.top - TRIGGER_GAP - tipRect.height < VIEWPORT_MARGIN) {
      if (triggerRect.bottom + TRIGGER_GAP + tipRect.height <= vh - VIEWPORT_MARGIN) {
        placement = 'bottom';
      }
    }

    const top = placement === 'bottom'
      ? Math.min(vh - VIEWPORT_MARGIN - tipRect.height, triggerRect.bottom + TRIGGER_GAP)
      : Math.max(VIEWPORT_MARGIN, triggerRect.top - TRIGGER_GAP - tipRect.height);

    const triggerCenterX = triggerRect.left + triggerRect.width / 2;
    const rawLeft = triggerCenterX - tipRect.width / 2;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(vw - VIEWPORT_MARGIN - tipRect.width, rawLeft)
    );

    const arrowLeft = Math.max(
      ARROW_HALF + 4,
      Math.min(tipRect.width - ARROW_HALF - 4, triggerCenterX - left)
    );

    setState({
      ...state,
      placement,
      top,
      left,
      arrowLeft,
      visible: true,
    });
  }, [state]);

  if (!state) return null;

  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      className={`global-tooltip global-tooltip--${state.placement}${state.visible ? ' is-visible' : ''}`}
      style={{
        top: `${state.top}px`,
        left: `${state.left}px`,
        '--tooltip-arrow-left': `${state.arrowLeft}px`,
      } as React.CSSProperties}
    >
      {state.text}
    </div>,
    document.body
  );
};
