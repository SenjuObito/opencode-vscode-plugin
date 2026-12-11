import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ToastAction, ToastMessage } from '../components/Toast';
import type { SettingsTab } from '../components/settings/SettingsSidebar';
import type { ContextInfo, ViewMode } from '../hooks';
import { DEFAULT_STATUS } from './MessagesContext';
import { APP_VERSION } from '../version/version';
import {
  getUnseenAnnouncements,
  markChangelogSeen,
  shouldAutoOpenChangelog,
} from '../version/announcements';

/** Let startup settle (history/theme) before the dialog covers the screen. */
const CHANGELOG_AUTO_OPEN_DELAY_MS = 700;

export interface UIStateContextValue {
  // Navigation
  currentView: ViewMode;
  setCurrentView: React.Dispatch<React.SetStateAction<ViewMode>>;
  settingsInitialTab: SettingsTab | undefined;
  setSettingsInitialTab: React.Dispatch<React.SetStateAction<SettingsTab | undefined>>;

  // Toasts
  toasts: ToastMessage[];
  addToast: (
    message: string,
    type?: ToastMessage['type'],
    action?: ToastAction,
    options?: { duration?: number },
  ) => void;
  dismissToast: (id: string) => void;
  clearToasts: () => void;

  // Misc dialogs that don't belong to useDialogManagement
  addModelDialogOpen: boolean;
  setAddModelDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;

  // Changelog / announcements dialog (auto-opened on a version bump or when a
  // hand-written announcement is still unread)
  showChangelogDialog: boolean;
  openChangelogDialog: () => void;
  closeChangelogDialog: () => void;

  // Active editor context (file + selection)
  contextInfo: ContextInfo | null;
  setContextInfo: React.Dispatch<React.SetStateAction<ContextInfo | null>>;

  // Chat input draft (kept here for cross-view persistence)
  draftInput: string;
  setDraftInput: React.Dispatch<React.SetStateAction<string>>;

  // In-conversation search panel (Cmd/Ctrl+F)
  searchOpen: boolean;
  setSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const UIStateContext = createContext<UIStateContextValue | null>(null);

/**
 * Provides view-level UI state: navigation (currentView), toast queue,
 * miscellaneous dialogs, active editor context info, and the chat input draft.
 *
 * Stage 3 of TASK-P1-01.
 */
export function UIStateProvider({ children }: { children: ReactNode }) {
  const [currentView, setCurrentView] = useState<ViewMode>('chat');
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab | undefined>(undefined);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [addModelDialogOpen, setAddModelDialogOpen] = useState<boolean>(false);
  const [showChangelogDialog, setShowChangelogDialog] = useState<boolean>(false);
  const [contextInfo, setContextInfo] = useState<ContextInfo | null>(null);
  const [draftInput, setDraftInput] = useState<string>('');
  const [searchOpen, setSearchOpen] = useState<boolean>(false);

  const addToast = useCallback((
    message: string,
    type: ToastMessage['type'] = 'info',
    action?: ToastAction,
    options?: { duration?: number },
  ) => {
    if (message === DEFAULT_STATUS || !message) return;
    const id = `toast-${Date.now()}-${Math.random()}`;
    setToasts((prev) => {
      // Deduplicate: if an identical message is already showing, do not stack another copy
      const existingIndex = prev.findIndex((t) => t.message === message && t.type === type);
      if (existingIndex !== -1) {
        const updated = [...prev];
        updated[existingIndex] = { id, message, type, action, duration: options?.duration };
        return updated;
      }
      return [...prev, { id, message, type, action, duration: options?.duration }];
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const clearToasts = useCallback(() => { setToasts([]); }, []);

  // First start after an upgrade (or the first start that sees a new
  // announcement) opens the dialog. The delay keeps it from covering the
  // initial history/theme render.
  useEffect(() => {
    if (!shouldAutoOpenChangelog(APP_VERSION)) return undefined;
    const timer = window.setTimeout(() => setShowChangelogDialog(true), CHANGELOG_AUTO_OPEN_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const closeChangelogDialog = useCallback(() => {
    markChangelogSeen(
      APP_VERSION,
      getUnseenAnnouncements().map((announcement) => announcement.id),
    );
    setShowChangelogDialog(false);
  }, []);

  const openChangelogDialog = useCallback(() => {
    setShowChangelogDialog(true);
  }, []);

  const value = useMemo<UIStateContextValue>(
    () => ({
      currentView, setCurrentView,
      settingsInitialTab, setSettingsInitialTab,
      toasts, addToast, dismissToast, clearToasts,
      addModelDialogOpen, setAddModelDialogOpen,
      showChangelogDialog, openChangelogDialog, closeChangelogDialog,
      contextInfo, setContextInfo,
      draftInput, setDraftInput,
      searchOpen, setSearchOpen,
    }),
    [
      currentView, settingsInitialTab,
      toasts, addToast, dismissToast, clearToasts,
      addModelDialogOpen,
      showChangelogDialog, openChangelogDialog, closeChangelogDialog,
      contextInfo, draftInput,
      searchOpen,
    ],
  );

  return <UIStateContext.Provider value={value}>{children}</UIStateContext.Provider>;
}

export function useUIState(): UIStateContextValue {
  const ctx = useContext(UIStateContext);
  if (ctx === null) {
    throw new Error('useUIState must be used within a UIStateProvider');
  }
  return ctx;
}

export { UIStateContext };
