import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { SubagentHistoryResponse, SubagentInfo } from '../../types';
import { sendBridgeEvent } from '../../utils/bridge';
import { subagentStatusIconMap } from './types';
import SubagentProcessDetails from './SubagentProcessDetails';

interface SubagentListProps {
  subagents: SubagentInfo[];
  histories?: Record<string, SubagentHistoryResponse>;
  currentSessionId?: string | null;
  currentProvider: string;
  isStreaming?: boolean;
}

interface SubagentRowProps {
  subagent: SubagentInfo;
  isExpanded: boolean;
  history: SubagentHistoryResponse | undefined;
  canLoad: boolean;
  onToggle: (id: string) => void;
  t: TFunction;
}

const SubagentRow = memo(({ subagent, isExpanded, history, canLoad, onToggle, t }: SubagentRowProps) => {
  const statusIcon = subagentStatusIconMap[subagent.status] ?? 'codicon-circle-outline';
  const statusClass = `status-${subagent.status}`;

  const handleClick = useCallback(() => {
    onToggle(subagent.id);
  }, [onToggle, subagent.id]);

  return (
    <div className={`subagent-item-wrapper ${statusClass}`}>
      <button
        type="button"
        className={`subagent-item ${statusClass}`}
        onClick={handleClick}
      >
        <span className={`subagent-status-icon ${statusClass}`}>
          <span className={`codicon ${statusIcon}`} />
        </span>
        <span className="subagent-type">{subagent.type || t('statusPanel.subagentTab')}</span>
        <span className="subagent-description" data-tooltip={subagent.prompt}>
          {subagent.description || subagent.prompt?.slice(0, 50)}
        </span>
        <span className={`subagent-chevron codicon ${isExpanded ? 'codicon-chevron-down' : 'codicon-chevron-right'}`} />
      </button>

      {isExpanded && (
        <SubagentProcessDetails
          agentId={subagent.agentId}
          totalDurationMs={subagent.totalDurationMs}
          totalTokens={subagent.totalTokens}
          totalToolUseCount={subagent.totalToolUseCount}
          resultText={subagent.resultText}
          prompt={subagent.prompt}
          history={history}
          canLoad={canLoad}
        />
      )}
    </div>
  );
});

SubagentRow.displayName = 'SubagentRow';

const SubagentList = memo(({ subagents, histories = {}, currentSessionId, currentProvider }: SubagentListProps) => {
  const { t } = useTranslation();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Keep latest subagents/histories in refs so the polling effect can read fresh
  // values without re-running (and rebuilding the interval) on every change.
  const subagentsRef = useRef(subagents);
  const historiesRef = useRef(histories);
  useEffect(() => { subagentsRef.current = subagents; }, [subagents]);
  useEffect(() => { historiesRef.current = histories; }, [histories]);

  const requestHistory = useCallback((subagent: SubagentInfo) => {
    if (!currentSessionId) return;
    sendBridgeEvent('load_subagent_session', JSON.stringify({
      sessionId: currentSessionId,
      provider: currentProvider,
      agentId: subagent.agentId,
      agentPath: subagent.agentPath,
      description: subagent.description,
      toolUseId: subagent.id,
    }));
  }, [currentProvider, currentSessionId]);

  // Fetch the transcript once when a row is expanded. The row's status is
  // pushed by core (`subagent.status`), so there is deliberately no interval
  // here: a background child finishes while the panel is closed or the user is
  // looking elsewhere, and polling for that was both late and wasteful.
  useEffect(() => {
    if (!expandedId) return;
    const subagent = subagentsRef.current.find((item) => item.id === expandedId);
    if (!subagent || !currentSessionId) return;
    if (!historiesRef.current[expandedId]) {
      requestHistory(subagent);
    }
  }, [currentSessionId, expandedId, requestHistory]);

  const historyById = useMemo(() => histories, [histories]);

  const handleToggleRow = useCallback((id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  const canLoad = Boolean(currentSessionId);

  if (subagents.length === 0) {
    return <div className="status-panel-empty">{t('statusPanel.noSubagents')}</div>;
  }

  const completedCount = subagents.filter((s) => s.status === 'completed').length;
  const runningCount = subagents.filter((s) => s.status === 'running').length;

  return (
    <div className="sp-pop-shell">
      <div className="sp-pop-head">
        <div className="sp-pop-head-left">
          <span className="sp-pop-dot sp-pop-dot--subagent" />
          <span className="sp-pop-title">{t('statusPanel.subagentTab')}</span>
          <span className="sp-pop-badge">{completedCount} / {subagents.length}</span>
        </div>
        {runningCount > 0 && (
          <span className="sp-pop-meta sp-pop-meta--accent">{runningCount} {t('common.running', { defaultValue: '运行中' })}</span>
        )}
      </div>

      <div className="subagent-list">
        {subagents.map((subagent, index) => {
          const history = historyById[subagent.id] ?? (subagent.agentId ? historyById[subagent.agentId] : undefined);
          // Index fallback guards against rare cases where the bridge emits a
          // subagent without a stable id; without it React surfaces a duplicate-key
          // warning and may miscompare rows during streaming updates.
          return (
            <SubagentRow
              key={subagent.id ?? `subagent-${index}`}
              subagent={subagent}
              isExpanded={expandedId === subagent.id}
              history={history}
              canLoad={canLoad}
              onToggle={handleToggleRow}
              t={t}
            />
          );
        })}
      </div>
    </div>
  );
});

SubagentList.displayName = 'SubagentList';

export default SubagentList;
