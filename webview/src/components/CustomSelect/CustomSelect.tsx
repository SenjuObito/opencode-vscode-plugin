import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './CustomSelect.css';

export interface CustomSelectOption<T extends string | number = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface CustomSelectProps<T extends string | number = string> {
  value: T;
  options: CustomSelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
  'data-testid'?: string;
  style?: React.CSSProperties;
}

const VIEWPORT_MARGIN = 8;
const MENU_GAP = 6;

/**
 * Unified custom dropdown select matching the approved redesign preview.
 * - Renders in a portal so it is never clipped by overflow containers
 * - Menu width expands to fit longest option on a single line (capped to viewport)
 * - Uses a true 0px-gutter floating pill scrollbar that only appears while scrolling (zero arrows)
 */
export function CustomSelect<T extends string | number = string>({
  value,
  options,
  onChange,
  disabled = false,
  className = '',
  id,
  'aria-label': ariaLabel,
  'data-testid': dataTestId,
  style,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; minWidth: number; maxHeight: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const scrollTimerRef = useRef<number | null>(null);

  const selectedOption = options.find((opt) => String(opt.value) === String(value));

  const clearScrollTimer = () => {
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
  };

  const close = () => {
    clearScrollTimer();
    setScrolling(false);
    setThumb(null);
    setOpen(false);
    setCoords(null);
  };

  const updateThumb = () => {
    const el = menuRef.current;
    if (!el || el.scrollHeight <= el.clientHeight + 1) {
      setThumb(null);
      return;
    }
    const trackHeight = el.clientHeight - 8;
    const ratio = el.clientHeight / el.scrollHeight;
    const height = Math.max(24, trackHeight * ratio);
    const maxScroll = el.scrollHeight - el.clientHeight;
    const top = maxScroll > 0 ? (el.scrollTop / maxScroll) * (trackHeight - height) : 0;
    setThumb({ top, height });
  };

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !wrapRef.current || !menuRef.current) return;
    const tr = triggerRef.current.getBoundingClientRect();
    const mr = wrapRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const minWidth = Math.max(tr.width, 136);
    const maxMenuWidth = Math.min(320, vw - VIEWPORT_MARGIN * 2);
    const spaceBelow = vh - tr.bottom - MENU_GAP - VIEWPORT_MARGIN;
    const spaceAbove = tr.top - MENU_GAP - VIEWPORT_MARGIN;
    const openUp = spaceBelow < Math.min(mr.height, 260) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(300, openUp ? spaceAbove : spaceBelow));
    const renderedHeight = Math.min(mr.height, maxHeight);

    const top = openUp
      ? Math.max(VIEWPORT_MARGIN, tr.top - MENU_GAP - renderedHeight)
      : Math.min(vh - VIEWPORT_MARGIN - renderedHeight, tr.bottom + MENU_GAP);

    const menuWidth = Math.min(maxMenuWidth, Math.max(mr.width, minWidth));
    const rawLeft = tr.right - menuWidth;
    const left = Math.max(VIEWPORT_MARGIN, Math.min(vw - VIEWPORT_MARGIN - menuWidth, rawLeft));

    setCoords({ top, left, minWidth, maxHeight });
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || wrapRef.current?.contains(t)) return;
      close();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        triggerRef.current?.focus();
      }
    };
    const handleScroll = (e: Event) => {
      if (wrapRef.current && e.target instanceof Node && wrapRef.current.contains(e.target)) {
        return;
      }
      close();
    };

    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', close);

    return () => {
      clearScrollTimer();
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', close);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSelect = (opt: CustomSelectOption<T>) => {
    if (opt.disabled) return;
    onChange(opt.value);
    close();
  };

  const handleMenuScroll = () => {
    updateThumb();
    setScrolling(true);
    clearScrollTimer();
    scrollTimerRef.current = window.setTimeout(() => {
      setScrolling(false);
      scrollTimerRef.current = null;
    }, 700);
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid={dataTestId}
        style={style}
        className={`cc-custom-select-trigger${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
        onClick={() => {
          if (disabled) return;
          if (open) close();
          else setOpen(true);
        }}
      >
        <span className="cc-custom-select-value">{selectedOption?.label ?? String(value)}</span>
        <ChevronDown
          size={14}
          strokeWidth={2}
          className={`cc-custom-select-chevron${open ? ' is-open' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && createPortal(
        <div
          ref={wrapRef}
          className="cc-custom-select-menu-wrap"
          style={coords ? {
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            minWidth: `${coords.minWidth}px`,
            maxWidth: 'min(320px, calc(100vw - 16px))',
            opacity: 1,
          } : {
            top: '-9999px',
            left: '-9999px',
            maxWidth: 'min(320px, calc(100vw - 16px))',
            opacity: 0,
          }}
        >
          <div
            ref={menuRef}
            role="listbox"
            className="cc-custom-select-menu"
            style={coords ? { maxHeight: `${coords.maxHeight}px` } : undefined}
            onScroll={handleMenuScroll}
          >
            {options.map((opt) => {
              const isSelected = String(opt.value) === String(value);
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  className={`cc-custom-select-option${isSelected ? ' is-selected' : ''}`}
                  onClick={() => handleSelect(opt)}
                >
                  <span className="cc-custom-select-option-label">{opt.label}</span>
                  {isSelected && (
                    <Check
                      size={14}
                      strokeWidth={2.2}
                      className="cc-custom-select-check"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
          {thumb && (
            <div className={`cc-custom-select-scrollbar${scrolling ? ' is-visible' : ''}`} aria-hidden="true">
              <div
                className="cc-custom-select-scrollbar-thumb"
                style={{ top: `${thumb.top}px`, height: `${thumb.height}px` }}
              />
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
}
