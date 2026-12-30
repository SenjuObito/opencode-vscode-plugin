/**
 * Shared module-level store for live Marketplace downloads & GitHub stars.
 *
 * The extension host owns the network requests (`get_project_stats` ->
 * `onProjectStatsReceived`). Missing or failed values remain undefined — never
 * fabricated.
 */
import { useSyncExternalStore } from 'react';
import { sendBridgeEvent } from '../utils/bridge';

export interface ProjectStatsState {
  downloads?: number;
  installs?: number;
  stars?: number;
  loaded: boolean;
}

let state: ProjectStatsState = { loaded: false };
let bridgeInstalled = false;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Keep notifying other subscribers.
    }
  });
}

export function handleProjectStatsReceived(payload: unknown): void {
  let parsed: Record<string, unknown> | null = null;
  if (typeof payload === 'string') {
    try {
      parsed = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  } else if (payload && typeof payload === 'object') {
    parsed = payload as Record<string, unknown>;
  }
  if (!parsed) return;

  const num = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? v : undefined;

  state = {
    downloads: num(parsed.downloads),
    installs: num(parsed.installs),
    stars: num(parsed.stars),
    loaded: true,
  };
  emit();
}

function ensureBridgeCallback(): void {
  if (bridgeInstalled || typeof window === 'undefined') return;
  bridgeInstalled = true;
  (window as unknown as { onProjectStatsReceived?: (json: string) => void })
    .onProjectStatsReceived = handleProjectStatsReceived;
}

export function requestProjectStats(): void {
  ensureBridgeCallback();
  if (typeof window === 'undefined' || !window.sendToJava) {
    return;
  }
  sendBridgeEvent('get_project_stats');
}

export function getProjectStatsSnapshot(): ProjectStatsState {
  return state;
}

export function subscribeProjectStats(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useProjectStats(): ProjectStatsState {
  return useSyncExternalStore(subscribeProjectStats, getProjectStatsSnapshot);
}

// 模块加载即注册回调，确保宿主在 frontend_ready 主动推送缓存时不丢失。
ensureBridgeCallback();
