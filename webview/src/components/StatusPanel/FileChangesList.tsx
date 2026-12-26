import { CodiconSvg } from '../CodiconSvg';
import { memo, useCallback } from 'react';
import type React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { FileChangeSummary } from '../../types';
import { showEditableDiff, openFile } from '../../utils/bridge';
import FileIcon from './FileIcon';

interface FileChangesListProps {
  fileChanges: FileChangeSummary[];
  undoingFile: string | null;
  isDiscardingAll: boolean;
  onUndoClick: (fileChange: FileChangeSummary) => void;
  onDiscardAllClick: () => void;
  onKeepAllClick: () => void;
}

interface FileChangeRowProps {
  fileChange: FileChangeSummary;
  isUndoing: boolean;
  onOpen: (fileChange: FileChangeSummary) => void;
  onShowDiff: (fileChange: FileChangeSummary) => void;
  onUndo: (fileChange: FileChangeSummary) => void;
  t: TFunction;
}

const FileChangeRow = memo(({ fileChange, isUndoing, onOpen, onShowDiff, onUndo, t }: FileChangeRowProps) => {
  const status = String(fileChange.status || 'M');
  const statusClass = status === 'A' ? 'added' : status === 'D' ? 'deleted' : 'modified';
  // 编辑仍在进行中（tool_use 已发出、tool_result 未到达）：显示 pending 指示，
  // 并禁用撤销/对比——此时没有可撤销/可对比的确定内容。
  const isPending = fileChange.pending === true;

  const handleOpen = useCallback(() => {
    onOpen(fileChange);
  }, [onOpen, fileChange]);

  const handleOpenKeyDown = useCallback((event: React.KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen(fileChange);
    }
  }, [onOpen, fileChange]);

  const handleShowDiff = useCallback(() => {
    onShowDiff(fileChange);
  }, [onShowDiff, fileChange]);

  const handleUndo = useCallback(() => {
    onUndo(fileChange);
  }, [onUndo, fileChange]);

  return (
    <div className="file-change-item">
      {/* Status indicator (A/M) */}
      <span className={`file-change-status status-${statusClass}`}>
        {status}
      </span>
      {isPending && (
        <span
          className="file-change-status status-pending codicon codicon-loading codicon-modifier-spin"
          data-tooltip={t('statusPanel.editsPending')}
        />
      )}

      {/* File icon */}
      <FileIcon filePath={fileChange.filePath} />

      {/* File name — keyboard accessible since it acts as a button */}
      <span
        className="file-change-name"
        role="button"
        tabIndex={0}
        onClick={handleOpen}
        onKeyDown={handleOpenKeyDown}
        data-tooltip={fileChange.filePath}
      >
        {fileChange.fileName}
      </span>

      {/* Stats */}
      {(fileChange.additions > 0 || fileChange.deletions > 0) && (
        <span className="file-change-stats">
          {fileChange.additions > 0 && <span className="additions">+{fileChange.additions}</span>}
          {fileChange.deletions > 0 && <span className="deletions">-{fileChange.deletions}</span>}
        </span>
      )}

      {/* Actions */}
      <div className="file-change-actions">
        <button
          className="file-change-action-btn diff-btn"
          onClick={handleShowDiff}
          data-tooltip={t('statusPanel.showDiff')}
          disabled={isPending}
        >
          <CodiconSvg name="diff" className="codicon codicon-diff" />
        </button>
        <button
          className="file-change-action-btn undo-btn"
          onClick={handleUndo}
          data-tooltip={t('statusPanel.undoChanges')}
          disabled={isUndoing || isPending}
        >
          {isUndoing ? (
            <CodiconSvg name="loading" spin className="codicon codicon-loading" />
          ) : (
            <CodiconSvg name="discard" className="codicon codicon-discard" />
          )}
        </button>
      </div>
    </div>
  );
});

FileChangeRow.displayName = 'FileChangeRow';

const FileChangesList = memo(({
  fileChanges,
  undoingFile,
  isDiscardingAll,
  onUndoClick,
  onDiscardAllClick,
  onKeepAllClick,
}: FileChangesListProps) => {
  const { t } = useTranslation();

  const handleOpenFile = useCallback((fileChange: FileChangeSummary) => {
    openFile(fileChange.filePath, fileChange.lineStart, fileChange.lineEnd);
  }, []);

  const handleShowDiff = useCallback((fileChange: FileChangeSummary) => {
    const operations = fileChange.operations.map((op) => ({
      oldString: op.oldString,
      newString: op.newString,
      replaceAll: op.replaceAll,
    }));
    // Use editable diff view for selective accept/reject of changes
    const status = fileChange.status === 'A' ? 'A' : 'M';
    showEditableDiff(fileChange.filePath, operations, status);
  }, []);

  if (fileChanges.length === 0) {
    return <div className="status-panel-empty">{t('statusPanel.noFileChanges')}</div>;
  }

  const totalAdditions = fileChanges.reduce((sum, fc) => sum + fc.additions, 0);
  const totalDeletions = fileChanges.reduce((sum, fc) => sum + fc.deletions, 0);

  return (
    <div className="sp-pop-shell file-changes-container">
      {/* Header + batch action buttons */}
      <div className="sp-pop-head">
        <div className="sp-pop-head-left">
          <span className="sp-pop-title">{t('statusPanel.editsTab')}</span>
          <span className="sp-pop-badge">{fileChanges.length}</span>
          {(totalAdditions > 0 || totalDeletions > 0) && (
            <span className="file-change-stats">
              {totalAdditions > 0 && <span className="additions">+{totalAdditions}</span>}
              {totalDeletions > 0 && <span className="deletions">-{totalDeletions}</span>}
            </span>
          )}
        </div>
        <div className="sp-pop-actions">
          <button
            className="sp-mini-btn sp-mini-btn--danger"
            onClick={onDiscardAllClick}
            disabled={isDiscardingAll}
            data-tooltip={t('statusPanel.discardAll')}
          >
            {isDiscardingAll && (
              <CodiconSvg name="loading" spin className="codicon codicon-loading" />
            )}
            <span>{t('statusPanel.discardAll')}</span>
          </button>
          <button
            className="sp-mini-btn sp-mini-btn--primary"
            onClick={onKeepAllClick}
            data-tooltip={t('statusPanel.keepAll')}
          >
            <span>{t('statusPanel.keepAll')}</span>
          </button>
        </div>
      </div>

      {/* File list */}
      <div className="file-changes-list">
        {fileChanges.map((fileChange) => (
          <FileChangeRow
            key={fileChange.filePath}
            fileChange={fileChange}
            isUndoing={undoingFile === fileChange.filePath}
            onOpen={handleOpenFile}
            onShowDiff={handleShowDiff}
            onUndo={onUndoClick}
            t={t}
          />
        ))}
      </div>
    </div>
  );
});

FileChangesList.displayName = 'FileChangesList';

export default FileChangesList;
