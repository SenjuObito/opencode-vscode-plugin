import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import ConfirmDialog from './ConfirmDialog';
import PlanApprovalDialog from './PlanApprovalDialog';
import ChangelogDialog from './ChangelogDialog';
import CustomModelDialog from './settings/CustomModelDialog';
import { usePluginModels } from './settings/hooks/usePluginModels';
import { STORAGE_KEYS } from '../types/provider';
import { useDialogs } from '../contexts/DialogContext';
import { useUIState } from '../contexts/UIStateContext';
import ContextUsageDialog from './ContextUsageDialog';
import PermissionDialog from './PermissionDialog';
import AskUserQuestionDialog from './AskUserQuestionDialog';
import { DEFAULT_PERMISSION_DIALOG_TIMEOUT_SECONDS } from '../utils/permissionDialogTimeout';
import { useEffect } from 'react';
import { requestReleases, useReleases } from '../version/releasesStore';
import {
  getActiveAnnouncements,
  getLastSeenChangelogVersion,
  getUnseenAnnouncements,
} from '../version/announcements';
import { APP_VERSION } from '../version/version';

/**
 * Wrapper that manages plugin-level custom models for the add-model dialog.
 * Uses the shared usePluginModels hook for localStorage persistence.
 */
const AddModelDialogWrapper = ({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) => {
  // opencode-only: custom models always live under a single storage key. The
  // previous Codex branch (CODEX_CUSTOM_MODELS + context window toggle) is gone.
  const { models, updateModels } = usePluginModels(STORAGE_KEYS.CLAUDE_CUSTOM_MODELS);

  return (
    <CustomModelDialog
      isOpen={isOpen}
      models={models}
      onModelsChange={updateModels}
      onClose={onClose}
      contextWindowEnabled={false}
      initialAddMode
    />
  );
};

export interface AppDialogsProps {
  /** Session-management dialogs come from useSessionManagement, still passed as props. */
  showInterruptConfirm: boolean;
  onConfirmInterrupt: () => void;
  onCancelInterrupt: () => void;
  /** Permission dialog timeout in seconds (from backend config). */
  permissionDialogTimeoutSeconds?: number;
  /**
   * Whether prompt modals (permission / question / plan) may render.
   *
   * A prompt belongs to a tab, so it is only visible while that tab's chat page
   * is the one on screen. Queued prompts keep waiting in the tab; leaving the
   * chat page hides them (and pauses their countdown) instead of floating them
   * over settings / history.
   */
  promptsVisible?: boolean;
}

/**
 * Renders all top-level dialogs.
 * Permission / ask-user / plan / add-model state is read
 * from DialogContext and UIStateContext directly to avoid prop drilling 25+
 * fields from App.tsx (stage 4-5 of TASK-P1-01).
 */
export const AppDialogs = ({
  showInterruptConfirm,
  onConfirmInterrupt,
  onCancelInterrupt,
  permissionDialogTimeoutSeconds = DEFAULT_PERMISSION_DIALOG_TIMEOUT_SECONDS,
  promptsVisible = true,
}: AppDialogsProps) => {
  const { t } = useTranslation();
  const {
    planApprovalDialogOpen, currentPlanApprovalRequest,
    handlePlanApprovalApprove, handlePlanApprovalReject,
    contextUsageDialogOpen, contextUsageIsLoading, contextUsageData, closeContextUsageDialog,
    permissionDialogOpen, currentPermissionRequest,
    handlePermissionApprove, handlePermissionApproveAlways, handlePermissionSkip, handlePermissionTimeout,
    askUserQuestionDialogOpen, currentAskUserQuestionRequest,
    handleAskUserQuestionSubmit, handleAskUserQuestionSkip, handleAskUserQuestionTimeout,
  } = useDialogs();
  const {
    addModelDialogOpen, setAddModelDialogOpen,
    showChangelogDialog, closeChangelogDialog,
    setCurrentView, setSettingsInitialTab,
  } = useUIState();

  // "Support me" in the announcement opens the plugin's own support page
  // (Settings → Community) instead of an external site.
  const openSupportPage = useCallback(() => {
    closeChangelogDialog();
    setCurrentView('settings');
    setSettingsInitialTab('community');
  }, [closeChangelogDialog, setCurrentView, setSettingsInitialTab]);

  // On a new plugin version upgrade, always show active announcements (and the
  // Starlight Guardians wall) even if the announcement id was seen before.
  const unseenAnnouncements = useMemo(() => {
    if (!showChangelogDialog) return [];
    const isVersionUpgrade = getLastSeenChangelogVersion() !== APP_VERSION;
    return isVersionUpgrade ? getActiveAnnouncements() : getUnseenAnnouncements();
  }, [showChangelogDialog]);

  // `promptsVisible` is only the chat-view gate; the changelog must still show
  // on first start. Hide it only while an actionable prompt dialog is actually
  // on screen so the two overlays never stack.
  const promptDialogOpen = promptsVisible
    && (permissionDialogOpen || askUserQuestionDialogOpen || planApprovalDialogOpen);

  const releases = useReleases();
  const changelogOpen = showChangelogDialog && !promptDialogOpen;

  useEffect(() => {
    if (changelogOpen) {
      requestReleases();
    }
  }, [changelogOpen]);

  return (
    <>
      <ConfirmDialog
        isOpen={showInterruptConfirm}
        title={t('chat.createNewSession')}
        message={t('chat.confirmInterrupt')}
        confirmText={t('common.confirm')}
        cancelText={t('common.cancel')}
        onConfirm={onConfirmInterrupt}
        onCancel={onCancelInterrupt}
      />
      {/* Permission + AskUserQuestion now render as top-level popups (mirrors cc-gui).
          `isOpen` also carries the view gate: leaving the chat page hides the
          prompt (and clears its countdown) without losing it — it stays queued
          on its tab and comes back when that tab's page is shown again. */}
      <PermissionDialog
        isOpen={promptsVisible && permissionDialogOpen}
        request={currentPermissionRequest}
        onApprove={handlePermissionApprove}
        onApproveAlways={handlePermissionApproveAlways}
        onSkip={handlePermissionSkip}
        onTimeout={handlePermissionTimeout}
        timeoutSeconds={permissionDialogTimeoutSeconds}
      />
      <AskUserQuestionDialog
        isOpen={promptsVisible && askUserQuestionDialogOpen}
        request={currentAskUserQuestionRequest}
        onSubmit={handleAskUserQuestionSubmit}
        onCancel={handleAskUserQuestionSkip}
        onTimeout={handleAskUserQuestionTimeout}
        timeoutSeconds={permissionDialogTimeoutSeconds}
      />
      <PlanApprovalDialog
        isOpen={promptsVisible && planApprovalDialogOpen}
        request={currentPlanApprovalRequest}
        onApprove={handlePlanApprovalApprove}
        onReject={handlePlanApprovalReject}
        timeoutSeconds={permissionDialogTimeoutSeconds}
      />
      <AddModelDialogWrapper
        isOpen={addModelDialogOpen}
        onClose={() => setAddModelDialogOpen(false)}
      />
      <ChangelogDialog
        isOpen={changelogOpen}
        onClose={closeChangelogDialog}
        entries={releases.entries}
        loading={releases.loading && releases.entries.length === 0}
        error={releases.source === 'fallback' ? releases.error : undefined}
        announcements={unseenAnnouncements}
        onOpenSupportPage={openSupportPage}
      />
      {contextUsageDialogOpen ? (
        <ContextUsageDialog
          isOpen={contextUsageDialogOpen}
          isLoading={contextUsageIsLoading}
          data={contextUsageData}
          onClose={closeContextUsageDialog}
        />
      ) : null}
    </>
  );
};
