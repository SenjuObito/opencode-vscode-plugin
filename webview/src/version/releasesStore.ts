/**
 * Shared module-level store for GitHub release notes.
 *
 * The extension host owns the network I/O (`get_github_releases` ->
 * `onGithubReleasesReceived`). Both the startup changelog dialog and Settings
 * -> Community version history subscribe to this single source of truth.
 */
import { useSyncExternalStore } from 'react';
import { cardDebugLog, sendBridgeEvent } from '../utils/bridge';
import { CHANGELOG_DATA, type ChangelogEntry } from './changelog';
import { parseReleases } from './githubReleases';

export type ReleasesSource = 'idle' | 'remote' | 'fallback';

export interface ReleasesState {
  entries: ChangelogEntry[];
  loading: boolean;
  source: ReleasesSource;
  error?: string;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 5_000;

let state: ReleasesState = {
  entries: [],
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

function updateState(next: ReleasesState): void {
  state = next;
  emit();
}

function applyFallback(error?: string): void {
  clearRequestTimer();
  if (error) {
    cardDebugLog('[releasesStore] silently falling back to bundled CHANGELOG_DATA:', error);
  }
  updateState({
    entries: CHANGELOG_DATA,
    loading: false,
    source: 'fallback',
    error: undefined,
  });
}

export function handleGithubReleasesReceived(payload: unknown): void {
  clearRequestTimer();
  let parsed: { ok?: boolean; releases?: unknown; error?: string } | null = null;
  if (typeof payload === 'string') {
    try {
      parsed = JSON.parse(payload) as { ok?: boolean; releases?: unknown; error?: string };
    } catch {
      parsed = null;
    }
  } else if (payload && typeof payload === 'object') {
    parsed = payload as { ok?: boolean; releases?: unknown; error?: string };
  }

  if (!parsed || parsed.ok !== true) {
    // If the 5s silent fallback is already showing, keep it quiet instead of
    // surfacing a late host error banner to the user.
    if (state.source === 'fallback' && !state.loading) {
      cardDebugLog('[releasesStore] late host error ignored while showing fallback:', parsed?.error);
      return;
    }
    applyFallback(parsed?.error || 'Invalid releases response from host');
    return;
  }

  const entries = parseReleases(parsed.releases);
  if (entries.length > 0) {
    lastSuccessAt = Date.now();
    updateState({
      entries,
      loading: false,
      source: 'remote',
      error: undefined,
    });
    return;
  }

  applyFallback();
}

function ensureBridgeCallback(): void {
  if (bridgeInstalled || typeof window === 'undefined') return;
  bridgeInstalled = true;
  (window as unknown as { onGithubReleasesReceived?: (json: string) => void })
    .onGithubReleasesReceived = handleGithubReleasesReceived;
}

export function requestReleases(force = false): void {
  ensureBridgeCallback();
  if (state.loading) return;
  if (!force && state.source === 'remote' && Date.now() - lastSuccessAt < CACHE_TTL_MS) {
    return;
  }
  if (typeof window === 'undefined' || !window.sendToJava) {
    applyFallback('Host bridge unavailable');
    return;
  }
  updateState({
    ...state,
    loading: true,
    error: undefined,
  });
  clearRequestTimer();
  requestTimer = setTimeout(() => {
    requestTimer = null;
    if (state.loading) {
      cardDebugLog('[releasesStore] timed out loading GitHub releases, silently falling back to bundled CHANGELOG_DATA');
      applyFallback();
    }
  }, REQUEST_TIMEOUT_MS);
  sendBridgeEvent('get_github_releases');
}

export function getReleasesSnapshot(): ReleasesState {
  return state;
}

export function subscribeReleases(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useReleases(): ReleasesState {
  return useSyncExternalStore(subscribeReleases, getReleasesSnapshot);
}

// 模块加载即注册回调，确保宿主在 frontend_ready 主动预取推送时不丢失。
ensureBridgeCallback();
