import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { HistoryData, HistorySessionSummary } from '../../types';
import { sendWindowCommand } from '../../utils/bridge';
import { copyToClipboard } from '../../utils/copyUtils';
import { HistoryListItem, stopPropagationHandler } from './HistoryListItem';
import { HistoryFilters } from './HistoryFilters';
import { HistoryActions } from './HistoryActions';

type HistoryGroupKey = 'today' | 'yesterday' | 'thisWeek' | 'earlier';

const getHistoryGroupKey = (timestamp: string | undefined): HistoryGroupKey => {
  if (!timestamp) return 'earlier';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'earlier';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const startOfWeek = startOfToday - 6 * 86400000;
  const ts = date.getTime();
  if (ts >= startOfToday) return 'today';
  if (ts >= startOfYesterday) return 'yesterday';
  if (ts >= startOfWeek) return 'thisWeek';
  return 'earlier';
};

// Deep search timeout (milliseconds)
const DEEP_SEARCH_TIMEOUT_MS = 30000;

const ROOT_STYLE: React.CSSProperties = {
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
};

const LIST_WRAPPER_STYLE: React.CSSProperties = {
  flex: 1,
  overflow: 'hidden',
};

const SPINNER_STYLE: React.CSSProperties = {
  width: '48px',
  height: '48px',
  margin: '0 auto 16px',
  border: '4px solid rgba(133, 133, 133, 0.2)',
  borderTop: '4px solid #858585',
  borderRadius: '50%',
  animation: 'spin 1s linear infinite',
};

const CENTER_BLOCK_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const CENTER_BLOCK_FULL_HEIGHT_STYLE: React.CSSProperties = {
  ...CENTER_BLOCK_STYLE,
  height: '100%',
};

const EMPTY_TEXT_STYLE: React.CSSProperties = {
  textAlign: 'center',
  color: '#858585',
};

const EMPTY_ICON_STYLE: React.CSSProperties = {
  fontSize: '48px',
  marginBottom: '16px',
};

const EMPTY_HINT_STYLE: React.CSSProperties = {
  fontSize: '12px',
  marginTop: '8px',
};

interface HistoryViewProps {
  historyData: HistoryData | null;
  onLoadSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void; // Delete session callback
  onDeleteSessions: (sessionIds: string[]) => void; // Batch delete sessions callback
  onExportSession: (sessionId: string, title: string) => void; // Export session callback
  onToggleFavorite: (sessionId: string) => void; // Toggle favorite callback
  onUpdateTitle: (sessionId: string, newTitle: string) => void; // Update title callback
  onRetry?: () => void; // Reload/retry loading history data
}

const getComparableTimestamp = (timestamp: string | undefined) => {
  if (!timestamp) {
    return 0;
  }
  const value = new Date(timestamp).getTime();
  return Number.isNaN(value) ? 0 : value;
};

const deduplicateHistorySessions = (sessions: HistorySessionSummary[]) => {
  const deduplicated = new Map<string, HistorySessionSummary>();

  for (const session of sessions) {
    if (!session?.sessionId) {
      continue;
    }

    const existing = deduplicated.get(session.sessionId);
    if (!existing) {
      deduplicated.set(session.sessionId, session);
      continue;
    }

    const existingTs = getComparableTimestamp(existing.lastTimestamp);
    const incomingTs = getComparableTimestamp(session.lastTimestamp);
    const preferred = incomingTs >= existingTs ? session : existing;
    const fallback = preferred === session ? existing : session;

    deduplicated.set(session.sessionId, {
      ...preferred,
      title: preferred.title || fallback.title,
      messageCount: Math.max(preferred.messageCount || 0, fallback.messageCount || 0),
      isFavorited: preferred.isFavorited || fallback.isFavorited,
      favoritedAt: Math.max(preferred.favoritedAt || 0, fallback.favoritedAt || 0) || undefined,
      provider: preferred.provider || fallback.provider,
      model: preferred.model || fallback.model,
      agent: preferred.agent || fallback.agent,
      entrypoint: preferred.entrypoint || fallback.entrypoint,
    });
  }

  return Array.from(deduplicated.values());
};

const PAGE_SIZE = 20;

const HistoryView = ({ historyData, onLoadSession, onDeleteSession, onDeleteSessions, onExportSession, onToggleFavorite, onUpdateTitle, onRetry }: HistoryViewProps) => {
  const { t } = useTranslation();
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const [displayLimit, setDisplayLimit] = useState(PAGE_SIZE);
  const [filterTab, setFilterTab] = useState<'all' | 'favorite'>('all');
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null); // Session ID pending deletion
  const [inputValue, setInputValue] = useState(''); // Immediate value of search input
  const [searchQuery, setSearchQuery] = useState(''); // Actual search keyword (debounced)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null); // Session ID being edited
  const [editingTitle, setEditingTitle] = useState(''); // Title content being edited
  const [isDeepSearching, setIsDeepSearching] = useState(false);
  const deepSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null); // Copy status timeout timer
  const [copiedSessionId, setCopiedSessionId] = useState<string | null>(null); // Track which session ID was copied
  const [copyFailedSessionId, setCopyFailedSessionId] = useState<string | null>(null); // Track which session ID copy failed
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<string>>(() => new Set());
  const [isDeletingSelected, setIsDeletingSelected] = useState(false);

  // 12s内没有拿到列表 = 这次加载大概率失败了（serve 未就绪 / IPC 丢失）。
  // 给出重试入口，而不是让用户对着一个永远转圈的加载态。
  useEffect(() => {
    if (historyData) {
      setLoadTimedOut(false);
      return;
    }
    const timer = setTimeout(() => {
      setLoadTimedOut(true);
    }, 12000);
    return () => clearTimeout(timer);
  }, [historyData]);

  // Clean up all timeout timers on unmount
  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = null;
      }
    };
  }, []);

  // Debounce: update search keyword 300ms after input stops
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(inputValue);
    }, 300);

    return () => clearTimeout(timer);
  }, [inputValue]);

  // Reset displayLimit when search query, filter tab, or history sessions list updates
  useEffect(() => {
    setDisplayLimit(PAGE_SIZE);
  }, [searchQuery, filterTab, historyData?.sessions?.length]);

  // Sort and filter sessions: honor favorite filter tab, search title/ID
  const sessions = useMemo(() => {
    const rawSessions = deduplicateHistorySessions(historyData?.sessions ?? []);
    const q = searchQuery.trim().toLowerCase();

    const filteredSessions = rawSessions.filter((s) => {
      if (filterTab === 'favorite' && !s.isFavorited) return false;
      if (!q) return true;
      return (
        (s.title?.toLowerCase().includes(q) ?? false)
        || (s.sessionId?.toLowerCase().includes(q) ?? false)
      );
    });

    // Keep chronological order within time buckets; sort favorites tab by favoritedAt desc
    if (filterTab === 'favorite') {
      return [...filteredSessions].sort((a, b) => (b.favoritedAt || 0) - (a.favoritedAt || 0));
    }

    return [...filteredSessions].sort(
      (a, b) => getComparableTimestamp(b.lastTimestamp) - getComparableTimestamp(a.lastTimestamp),
    );
  }, [historyData?.sessions, searchQuery, filterTab]);

  const handleListScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
      setDisplayLimit(prev => (prev < sessions.length ? Math.min(prev + PAGE_SIZE, sessions.length) : prev));
    }
  }, [sessions.length]);

  const visibleSessions = useMemo(() => {
    return sessions.slice(0, displayLimit);
  }, [sessions, displayLimit]);

  const groupedSessions = useMemo(() => {
    const buckets: Record<HistoryGroupKey, HistorySessionSummary[]> = {
      today: [],
      yesterday: [],
      thisWeek: [],
      earlier: [],
    };
    for (const s of visibleSessions) {
      buckets[getHistoryGroupKey(s.lastTimestamp)].push(s);
    }
    const order: { key: HistoryGroupKey; label: string }[] = [
      { key: 'today', label: t('history.group.today', { defaultValue: '今天' }) },
      { key: 'yesterday', label: t('history.group.yesterday', { defaultValue: '昨天' }) },
      { key: 'thisWeek', label: t('history.group.thisWeek', { defaultValue: '本周' }) },
      { key: 'earlier', label: t('history.group.earlier', { defaultValue: '更早' }) },
    ];
    return order
      .map((entry) => ({ ...entry, items: buckets[entry.key] }))
      .filter((entry) => entry.items.length > 0);
  }, [visibleSessions, t]);

  const listFooter = useMemo(() => {
    if (sessions.length <= PAGE_SIZE) {
      return null;
    }
    if (displayLimit < sessions.length) {
      return (
        <div style={{ padding: '12px 0', textAlign: 'center', color: '#858585', fontSize: '12px' }}>
          {t('history.loadMore', { defaultValue: '向下滚动加载更多...' })}
        </div>
      );
    }
    return (
      <div style={{ padding: '12px 0', textAlign: 'center', color: '#858585', fontSize: '12px' }}>
        {t('history.allLoaded', { count: sessions.length, defaultValue: `已加载全部 ${sessions.length} 个会话` })}
      </div>
    );
  }, [displayLimit, sessions.length, t]);

  const selectedCount = selectedSessionIds.size;
  const allVisibleSelected = sessions.length > 0 && sessions.every(session => selectedSessionIds.has(session.sessionId));

  useEffect(() => {
    setSelectedSessionIds(prev => {
      if (prev.size === 0) {
        return prev;
      }

      const visibleSessionIds = new Set(sessions.map(session => session.sessionId));
      const next = new Set(Array.from(prev).filter(sessionId => visibleSessionIds.has(sessionId)));
      return next.size === prev.size ? prev : next;
    });
  }, [sessions]);

  const enterSelectionMode = useCallback(() => {
    setIsSelectionMode(true);
  }, []);

  const exitSelectionMode = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedSessionIds(new Set());
    setIsDeletingSelected(false);
  }, []);

  const toggleSessionSelection = useCallback((sessionId: string) => {
    setSelectedSessionIds(prev => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      return next;
    });
  }, []);

  const toggleSelectAllVisible = useCallback(() => {
    setSelectedSessionIds(prev => {
      if (sessions.length > 0 && sessions.every(session => prev.has(session.sessionId))) {
        return new Set();
      }
      return new Set(sessions.map(session => session.sessionId));
    });
  }, [sessions]);

  const handleDeleteRequest = useCallback((sessionId: string) => {
    setDeletingSessionId(sessionId);
  }, []);

  const handleExportRequest = useCallback((sessionId: string, title: string) => {
    onExportSession(sessionId, title);
  }, [onExportSession]);

  const handleFavoriteRequest = useCallback((sessionId: string) => {
    onToggleFavorite(sessionId);
  }, [onToggleFavorite]);

  const confirmDelete = useCallback(() => {
    if (deletingSessionId) {
      onDeleteSession(deletingSessionId);
      setDeletingSessionId(null);
    }
  }, [deletingSessionId, onDeleteSession]);

  const confirmDeleteSelected = useCallback(() => {
    if (selectedSessionIds.size === 0) {
      setIsDeletingSelected(false);
      return;
    }

    onDeleteSessions(Array.from(selectedSessionIds));
    exitSelectionMode();
  }, [selectedSessionIds, onDeleteSessions, exitSelectionMode]);

  const cancelDelete = useCallback(() => {
    setDeletingSessionId(null);
  }, []);

  const handleEditStart = useCallback((sessionId: string, currentTitle: string) => {
    setEditingSessionId(sessionId);
    setEditingTitle(currentTitle);
  }, []);

  const handleEditSave = useCallback((sessionId: string, title: string) => {
    const trimmedTitle = title.trim();

    if (!trimmedTitle) {
      return; // Title cannot be empty
    }

    if (trimmedTitle.length > 50) {
      return;
    }

    onUpdateTitle(sessionId, trimmedTitle);
    setEditingSessionId(null);
    setEditingTitle('');
  }, [onUpdateTitle]);

  const handleEditCancel = useCallback(() => {
    setEditingSessionId(null);
    setEditingTitle('');
  }, []);

  const handleCopySessionId = useCallback(async (sessionId: string) => {
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = null;
    }
    const success = await copyToClipboard(sessionId);
    if (success) {
      setCopiedSessionId(sessionId);
      setCopyFailedSessionId(null);
    } else {
      setCopyFailedSessionId(sessionId);
      setCopiedSessionId(null);
    }
    copyTimeoutRef.current = setTimeout(() => {
      setCopiedSessionId(null);
      setCopyFailedSessionId(null);
      copyTimeoutRef.current = null;
    }, 2000);
  }, []);

  // A new history payload (or a failed one) ends the refresh spinner. Depend on
  // the stable content fields so an unchanged list refresh still clears it.
  useEffect(() => {
    if (!historyData) return;
    if (deepSearchTimeoutRef.current) {
      clearTimeout(deepSearchTimeoutRef.current);
      deepSearchTimeoutRef.current = null;
    }
    setIsDeepSearching(false);
  }, [historyData?.success, historyData?.total, historyData?.sessions]);

  useEffect(() => () => {
    if (deepSearchTimeoutRef.current) {
      clearTimeout(deepSearchTimeoutRef.current);
    }
  }, []);

  const handleDeepSearch = useCallback(() => {
    setIsDeepSearching((prev) => {
      if (prev) return prev;
      sendWindowCommand('history.deepSearch');
      if (deepSearchTimeoutRef.current) {
        clearTimeout(deepSearchTimeoutRef.current);
      }
      deepSearchTimeoutRef.current = setTimeout(() => {
        setIsDeepSearching(false);
        deepSearchTimeoutRef.current = null;
      }, DEEP_SEARCH_TIMEOUT_MS);
      return true;
    });
  }, []);

  const handleItemClick = useCallback((session: HistorySessionSummary, isEditing: boolean) => {
    if (isSelectionMode) {
      toggleSessionSelection(session.sessionId);
      return;
    }
    if (!isEditing) {
      onLoadSession(session.sessionId);
    }
  }, [isSelectionMode, toggleSessionSelection, onLoadSession]);


  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setInputValue(e.target.value);
  }, []);

  const handleStartDeleteSelected = useCallback(() => {
    setIsDeletingSelected(true);
  }, []);

  const handleCancelDeleteSelected = useCallback(() => {
    setIsDeletingSelected(false);
  }, []);

  if (!historyData) {
    if (loadTimedOut) {
      return (
        <div className="messages-container" style={CENTER_BLOCK_STYLE}>
          <div style={EMPTY_TEXT_STYLE}>
            <div style={EMPTY_ICON_STYLE}>⏱️</div>
            <div style={{ marginBottom: '12px' }}>{t('history.loadTimeout', '加载历史记录超时')}</div>
            {onRetry && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setLoadTimedOut(false);
                  onRetry();
                }}
              >
                {t('history.retry', '重试')}
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="messages-container" style={CENTER_BLOCK_STYLE}>
        <div style={EMPTY_TEXT_STYLE}>
          <div style={SPINNER_STYLE}></div>
          <div>{t('history.loading')}</div>
        </div>
      </div>
    );
  }

  if (!historyData.success) {
    return (
      <div className="messages-container" style={CENTER_BLOCK_STYLE}>
        <div style={EMPTY_TEXT_STYLE}>
          <div style={EMPTY_ICON_STYLE}>⚠️</div>
          <div style={{ marginBottom: '12px' }}>{historyData.error ?? t('history.loadFailed')}</div>
          {onRetry && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setLoadTimedOut(false);
                onRetry();
              }}
            >
              {t('history.retry', '重试')}
            </button>
          )}
        </div>
      </div>
    );
  }

  // Render empty state (no search results or no sessions)
  const renderEmptyState = () => {
    // If search returned no results
    if (searchQuery.trim() && sessions.length === 0) {
      return (
        <div className="messages-container" style={CENTER_BLOCK_FULL_HEIGHT_STYLE}>
          <div style={EMPTY_TEXT_STYLE}>
            <div style={EMPTY_ICON_STYLE}>🔍</div>
            <div>{t('history.noSearchResults')}</div>
            <div style={EMPTY_HINT_STYLE}>{t('history.tryOtherKeywords')}</div>
          </div>
        </div>
      );
    }

    // If there are no sessions at all
    if (!searchQuery.trim() && sessions.length === 0) {
      return (
        <div className="messages-container" style={CENTER_BLOCK_FULL_HEIGHT_STYLE}>
          <div style={EMPTY_TEXT_STYLE}>
            <div style={EMPTY_ICON_STYLE}>📭</div>
            <div>{t('history.noSessions')}</div>
            <div style={EMPTY_HINT_STYLE}>{t('history.noSessionsDesc')}</div>
          </div>
        </div>
      );
    }

    return null;
  };

  const renderHistoryItem = (session: HistorySessionSummary) => (
    <HistoryListItem
      key={`${session.sessionId}-${session.lastTimestamp ?? '0'}`}
      session={session}
      isEditing={editingSessionId === session.sessionId}
      isSelected={selectedSessionIds.has(session.sessionId)}
      isSelectionMode={isSelectionMode}
      isCopied={copiedSessionId === session.sessionId}
      isCopyFailed={copyFailedSessionId === session.sessionId}
      editingTitle={editingSessionId === session.sessionId ? editingTitle : ''}
      searchQuery={searchQuery}
      t={t}
      onItemClick={handleItemClick}
      onSelectionToggle={toggleSessionSelection}
      onEditStart={handleEditStart}
      onEditSave={handleEditSave}
      onEditCancel={handleEditCancel}
      onEditTitleChange={setEditingTitle}
      onExport={handleExportRequest}
      onDelete={handleDeleteRequest}
      onFavorite={handleFavoriteRequest}
      onCopySessionId={handleCopySessionId}
    />
  );

  return (
    <div style={ROOT_STYLE}>
      <div className="history-header">
        {isSelectionMode ? (
          <div className="history-header-main">
            <div className="history-selection-summary">
              {t('history.selectedSessions', { count: selectedCount })}
            </div>
            <HistoryActions
              isSelectionMode={isSelectionMode}
              selectedCount={selectedCount}
              visibleCount={sessions.length}
              allVisibleSelected={allVisibleSelected}
              isDeepSearching={isDeepSearching}
              t={t}
              onEnterSelectionMode={enterSelectionMode}
              onExitSelectionMode={exitSelectionMode}
              onToggleSelectAllVisible={toggleSelectAllVisible}
              onStartDeleteSelected={handleStartDeleteSelected}
              onDeepSearch={handleDeepSearch}
            />
          </div>
        ) : (
          <div className="history-toolbar-row">
            <HistoryFilters
              inputValue={inputValue}
              onInputChange={handleInputChange}
              t={t}
            />
            <div className="history-filter-segment" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={filterTab === 'all'}
                className={`history-segment-btn ${filterTab === 'all' ? 'active' : ''}`}
                onClick={() => setFilterTab('all')}
              >
                {t('history.filterAll', { defaultValue: '全部' })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filterTab === 'favorite'}
                className={`history-segment-btn ${filterTab === 'favorite' ? 'active' : ''}`}
                onClick={() => setFilterTab('favorite')}
              >
                {t('history.filterFavorite', { defaultValue: '收藏' })}
              </button>
            </div>
            <HistoryActions
              isSelectionMode={isSelectionMode}
              selectedCount={selectedCount}
              visibleCount={sessions.length}
              allVisibleSelected={allVisibleSelected}
              isDeepSearching={isDeepSearching}
              t={t}
              onEnterSelectionMode={enterSelectionMode}
              onExitSelectionMode={exitSelectionMode}
              onToggleSelectAllVisible={toggleSelectAllVisible}
              onStartDeleteSelected={handleStartDeleteSelected}
              onDeepSearch={handleDeepSearch}
            />
          </div>
        )}
      </div>

      <div style={LIST_WRAPPER_STYLE}>
        {sessions.length > 0 ? (
          <div className="messages-container history-scroll-container" onScroll={handleListScroll}>
            {groupedSessions.map((group) => (
              <div key={group.key} className="history-group">
                <div className="history-group-label">{group.label}</div>
                {group.items.map(renderHistoryItem)}
              </div>
            ))}
            {listFooter}
          </div>
        ) : (
          renderEmptyState()
        )}
      </div>

      {/* Delete confirmation dialog */}
      {deletingSessionId && (
        <div className="modal-overlay" onClick={cancelDelete} role="presentation">
          <div className="modal-content" onClick={stopPropagationHandler}>
            <h3>{t('history.confirmDelete')}</h3>
            <p>{t('history.deleteMessage')}</p>
            <div className="modal-actions">
              <button className="modal-btn modal-btn-cancel" onClick={cancelDelete}>
                {t('common.cancel')}
              </button>
              <button className="modal-btn modal-btn-danger" onClick={confirmDelete}>
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {isDeletingSelected && (
        <div className="modal-overlay" onClick={handleCancelDeleteSelected} role="presentation">
          <div className="modal-content" onClick={stopPropagationHandler} role="dialog" aria-modal="true" aria-labelledby="delete-selected-title">
            <h3 id="delete-selected-title">{t('history.confirmDeleteSelected')}</h3>
            <p>{t('history.deleteSelectedMessage', { count: selectedCount })}</p>
            <div className="modal-actions">
              <button className="modal-btn modal-btn-cancel" onClick={handleCancelDeleteSelected}>
                {t('common.cancel')}
              </button>
              <button className="modal-btn modal-btn-danger" onClick={confirmDeleteSelected}>
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HistoryView;
