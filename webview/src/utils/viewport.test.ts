import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getLogicalOffsetTop, getElementViewportRect } from './viewport';

describe('getLogicalOffsetTop', () => {
  let appEl: HTMLElement;
  let originalInnerHeight: number;

  beforeEach(() => {
    appEl = document.createElement('div');
    originalInnerHeight = window.innerHeight;
    vi.spyOn(document, 'getElementById').mockImplementation(
      (id: string) => (id === 'app' ? appEl : null) as HTMLElement | null,
    );
    vi.spyOn(appEl, 'getBoundingClientRect');
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: originalInnerHeight,
    });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const setAppRect = (height: number) => {
    vi.mocked(appEl.getBoundingClientRect).mockReturnValue({
      height,
      width: 800,
      top: 0,
      left: 0,
      right: 800,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
  };

  const setZoom = (zoom: string) => {
    vi.stubGlobal(
      'getComputedStyle',
      () => ({ zoom }) as unknown as CSSStyleDeclaration,
    );
  };

  const makeEl = (top: number) => {
    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      top,
      height: 0,
      width: 0,
      left: 0,
      right: 0,
      bottom: top,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    return el;
  };

  it('returns the raw delta when zoom is 1 (no #app zoom)', () => {
    setZoom('1');
    setAppRect(1000);
    const node = makeEl(200);
    const container = makeEl(50);
    // 200 - 50 = 150, no compensation
    expect(getLogicalOffsetTop(node, container)).toBe(150);
  });

  it('divides the delta by zoom on newer JCEF (appRect.height == innerHeight)', () => {
    // The user's case: 90% zoom, newer variant where gBCR returns zoomed values.
    setZoom('0.9');
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 1000,
    });
    setAppRect(1000); // == innerHeight -> newer variant
    const node = makeEl(200);
    const container = makeEl(50);
    // raw delta 150 is zoom-scaled; /0.9 = 166.66... (the true layout delta)
    expect(getLogicalOffsetTop(node, container)).toBeCloseTo(166.667, 2);
  });

  it('returns the raw delta on older JCEF (appRect.height != innerHeight)', () => {
    // Older builds return unzoomed layout values: appRect.height = innerHeight / zoom.
    setZoom('0.9');
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 1000,
    });
    setAppRect(1111); // 1000 / 0.9 ~ 1111, != innerHeight -> older variant
    const node = makeEl(200);
    const container = makeEl(50);
    expect(getLogicalOffsetTop(node, container)).toBe(150);
  });
});

describe('getElementViewportRect', () => {
  let appEl: HTMLElement;
  let originalInnerHeight: number;

  beforeEach(() => {
    appEl = document.createElement('div');
    appEl.id = 'app';
    document.body.appendChild(appEl);
    originalInnerHeight = window.innerHeight;
    vi.spyOn(appEl, 'getBoundingClientRect');
  });

  afterEach(() => {
    appEl.remove();
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: originalInnerHeight,
    });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const setAppRect = (height: number) => {
    vi.mocked(appEl.getBoundingClientRect).mockReturnValue({
      height,
      width: 400,
      top: 0,
      left: 0,
      right: 400,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
  };

  const setZoom = (zoom: string) => {
    vi.stubGlobal(
      'getComputedStyle',
      () => ({ zoom }) as unknown as CSSStyleDeclaration,
    );
  };

  const makeChildRect = (el: HTMLElement, rect: { left: number; top: number; right: number; bottom: number; width: number; height: number }) => {
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      ...rect,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    } as DOMRect);
  };

  it('returns the raw rect when zoom is 1', () => {
    setZoom('1');
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 800 });
    setAppRect(800);
    const child = document.createElement('div');
    appEl.appendChild(child);
    makeChildRect(child, { left: 0, top: 40, right: 400, bottom: 800, width: 400, height: 760 });
    const result = getElementViewportRect(child);
    expect(result.right).toBe(400);
    expect(result.width).toBe(400);
    expect(result.top).toBe(40);
  });

  it('scales rect by zoom on older Chromium/JCEF when zoom > 1 (prevents leftward shift)', () => {
    setZoom('1.2');
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 960 });
    setAppRect(800); // 960 / 1.2 = 800 != 960 -> older unzoomed variant
    const child = document.createElement('div');
    appEl.appendChild(child);
    makeChildRect(child, { left: 0, top: 40, right: 333.33, bottom: 800, width: 333.33, height: 760 });
    const result = getElementViewportRect(child);
    expect(result.right).toBeCloseTo(400, 1);
    expect(result.top).toBeCloseTo(48, 1);
    expect(result.bottom).toBeCloseTo(960, 1);
    expect(result.width).toBeCloseTo(400, 1);
    expect(result.height).toBeCloseTo(912, 1);
  });

  it('scales rect by zoom on older Chromium/JCEF when zoom < 1 (prevents rightward overflow)', () => {
    setZoom('0.9');
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 900 });
    setAppRect(1000); // 900 / 0.9 = 1000 != 900 -> older unzoomed variant
    const child = document.createElement('div');
    appEl.appendChild(child);
    makeChildRect(child, { left: 0, top: 50, right: 444.44, bottom: 1000, width: 444.44, height: 950 });
    const result = getElementViewportRect(child);
    expect(result.right).toBeCloseTo(400, 1);
    expect(result.top).toBeCloseTo(45, 1);
    expect(result.bottom).toBeCloseTo(900, 1);
  });

  it('does not double-scale on newer Chromium/JCEF (appRect.height == innerHeight)', () => {
    setZoom('1.2');
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 960 });
    setAppRect(960); // == innerHeight -> newer zoomed variant
    const child = document.createElement('div');
    appEl.appendChild(child);
    makeChildRect(child, { left: 0, top: 48, right: 400, bottom: 960, width: 400, height: 912 });
    const result = getElementViewportRect(child);
    expect(result.right).toBe(400);
    expect(result.top).toBe(48);
    expect(result.height).toBe(912);
  });

  it('does not scale elements outside #app', () => {
    setZoom('1.2');
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 960 });
    setAppRect(800);
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    makeChildRect(outside, { left: 10, top: 20, right: 310, bottom: 520, width: 300, height: 500 });
    const result = getElementViewportRect(outside);
    expect(result.right).toBe(310);
    expect(result.width).toBe(300);
    outside.remove();
  });
});
