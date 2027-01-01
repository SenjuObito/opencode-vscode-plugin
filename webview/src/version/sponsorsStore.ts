/**
 * Shared module-level store for sponsors data.
 *
 * Initializes with build-time `SPONSORS_DATA` so the first frame is instant and
 * never shows a spinner or blank card. Requests fresh `SPONSORS.md` from the
 * host (`get_sponsors` -> `onSponsorsReceived`) and upgrades seamlessly on
 * success; failures or timeouts silently keep the local bundled list.
 */
import { useSyncExternalStore } from 'react';
import { cardDebugLog, sendBridgeEvent } from '../utils/bridge';
import { SPONSORS_DATA, type SponsorEntry } from './sponsors';

export type SponsorsSource = 'idle' | 'fallback' | 'remote';

export interface SponsorsState {
  sponsors: SponsorEntry[];
  loading: boolean;
  source: SponsorsSource;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 5_000;

let state: SponsorsState = {
  sponsors: [],
  loading: false,
  source: 'idle',
};
let lastSuccessAt = 0;
let bridgeInstalled = false;
let requestTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function clearRequestTimer(): void {
  if (requestTimer !== null) {
    clearTimeout(requestTimer);
    requestTimer = null;
  }
}

function emit(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Keep notifying remaining subscribers.
    }
  });
}

function isValidSponsorEntry(item: unknown): item is SponsorEntry {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string'
    && typeof candidate.order === 'number'
    && typeof candidate.name === 'string'
    && typeof candidate.amount === 'number'
    && typeof candidate.amountLabel === 'string'
    && (candidate.date === null || typeof candidate.date === 'string')
  );
}

function applyFallback(reason: string): void {
  clearRequestTimer();
  cardDebugLog('[sponsorsStore] silently falling back to bundled SPONSORS_DATA:', reason);
  state = {
    sponsors: SPONSORS_DATA,
    loading: false,
    source: 'fallback',
  };
  emit();
}

export function handleSponsorsReceived(payload: unknown): void {
  clearRequestTimer();

  let parsed: { ok?: boolean; sponsors?: unknown; error?: string } | null = null;
  if (typeof payload === 'string') {
    try {
      parsed = JSON.parse(payload) as { ok?: boolean; sponsors?: unknown; error?: string };
    } catch {
      parsed = null;
    }
  } else if (payload && typeof payload === 'object') {
    parsed = payload as { ok?: boolean; sponsors?: unknown; error?: string };
  }

  if (!parsed || parsed.ok !== true || !Array.isArray(parsed.sponsors)) {
    if (state.source === 'fallback' && !state.loading) {
      cardDebugLog('[sponsorsStore] late host error ignored while showing fallback:', parsed?.error);
      return;
    }
    applyFallback(parsed?.error || 'invalid payload');
    return;
  }

  const valid = parsed.sponsors.filter(isValidSponsorEntry);
  if (valid.length === 0) {
    applyFallback('empty remote list');
    return;
  }

  lastSuccessAt = Date.now();
  state = {
    sponsors: valid,
    loading: false,
    source: 'remote',
  };
  emit();
}

function ensureBridgeCallback(): void {
  if (bridgeInstalled || typeof window === 'undefined') return;
  bridgeInstalled = true;
  (window as unknown as { onSponsorsReceived?: (json: string) => void })
    .onSponsorsReceived = handleSponsorsReceived;
}

export function requestSponsors(force = false): void {
  ensureBridgeCallback();
  if (state.loading) return;
  if (!force && state.source === 'remote' && Date.now() - lastSuccessAt < CACHE_TTL_MS) {
    return;
  }
  if (typeof window === 'undefined' || !window.sendToJava) {
    applyFallback('host bridge unavailable');
    return;
  }
  state = {
    ...state,
    loading: true,
  };
  emit();
  clearRequestTimer();
  requestTimer = setTimeout(() => {
    requestTimer = null;
    if (state.loading) {
      applyFallback('timed out loading online SPONSORS.md');
    }
  }, REQUEST_TIMEOUT_MS);
  sendBridgeEvent('get_sponsors');
}

export function getSponsorsSnapshot(): SponsorsState {
  return state;
}

export function subscribeSponsors(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSponsors(): SponsorsState {
  return useSyncExternalStore(subscribeSponsors, getSponsorsSnapshot);
}

// 模块加载即注册回调，确保宿主预取推送时不丢失。
ensureBridgeCallback();
