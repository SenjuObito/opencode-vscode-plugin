import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { Skill, SkillsConfig, SkillScope, SkillFilter } from '../../types/skill';
import { sendToJava } from '../../utils/bridge';
import { SkillHelpDialog } from './SkillHelpDialog';
import { SkillConfirmDialog } from './SkillConfirmDialog';
import { copyToClipboard } from '../../utils/copyUtils';
import { ToastContainer, type ToastMessage } from '../Toast';

interface SkillsSettingsSectionProps {
  currentProvider?: string;
}

/** 按磁盘标识去重，保留先出现的那条（host 已按来源优先级排序）。 */
function dedupeBySkillId(list: Skill[]): Skill[] {
  const seen = new Set<string>();
  const result: Skill[] = [];
  for (const skill of list) {
    const key = skill.skillId || skill.id;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(skill);
  }
  return result;
}

/**
 * Skills settings component
 * Manages OpenCode Skills (global/local scopes)
 */
export function SkillsSettingsSection({ currentProvider: _currentProvider }: SkillsSettingsSectionProps = {}) {
  const { t } = useTranslation();
  // Skills data (single source of truth: OpenCode runtime /skill / /api/skill)
  const [skills, setSkills] = useState<SkillsConfig>({ global: {}, local: {}, builtin: {}, user: {}, repo: {} });
  const [loading, setLoading] = useState(true);
  const [expandedSkills, setExpandedSkills] = useState<Set<string>>(new Set());

  // UI state
  const [showDropdown, setShowDropdown] = useState(false);
  const [currentFilter, setCurrentFilter] = useState<SkillFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Dialog state
  const [showHelpDialog, setShowHelpDialog] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [deletingSkill, setDeletingSkill] = useState<Skill | null>(null);

  // Skills currently being toggled (used to disable buttons and prevent duplicate clicks)
  const [togglingSkills, setTogglingSkills] = useState<Set<string>>(new Set());

  // Toast state
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Toast helper functions
  const addToast = useCallback((message: string, type: ToastMessage['type'] = 'info') => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
  }, []);

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  };

  // Compute Skills lists from OpenCode runtime response
  const primarySkillList = useMemo(
    () => dedupeBySkillId(Object.values(skills.global ?? {})),
    [skills.global]
  );
  const secondarySkillList = useMemo(
    () => dedupeBySkillId(Object.values(skills.local ?? {})),
    [skills.local]
  );
  const builtinSkillList = useMemo(
    () => dedupeBySkillId(Object.values(skills.builtin ?? {})),
    [skills.builtin]
  );
  const allSkillList = useMemo(
    () => [...builtinSkillList, ...primarySkillList, ...secondarySkillList],
    [builtinSkillList, primarySkillList, secondarySkillList]
  );

  // Filtered Skills list
  const filteredSkills = useMemo(() => {
    let list: Skill[] = [];
    if (currentFilter === 'all') {
      list = allSkillList;
    } else if (currentFilter === 'global' || currentFilter === 'user') {
      list = primarySkillList;
    } else if (currentFilter === 'builtin') {
      list = builtinSkillList;
    } else {
      list = secondarySkillList;
    }

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      list = list.filter(s =>
        s.name.toLowerCase().includes(query) ||
        (s.skillId || '').toLowerCase().includes(query) ||
        s.path.toLowerCase().includes(query) ||
        (s.description && s.description.toLowerCase().includes(query))
      );
    }

    return list;
  }, [currentFilter, searchQuery, allSkillList, primarySkillList, secondarySkillList, builtinSkillList]);

  // Counts
  const totalCount = allSkillList.length;
  const loadedCount = allSkillList.length;

  const loadSkills = useCallback(() => {
    setLoading(true);
    console.log('[SkillsSettings] loadSkills: sending get_all_skills');
    sendToJava('get_all_skills', {});
  }, []);

  // Initialization
  useEffect(() => {
    // Register callback: Java side returns Skills list
    window.updateSkills = (jsonStr: string) => {
      try {
        const data = JSON.parse(jsonStr);
        // Normalize: host may send array or partial object
        const normalized: SkillsConfig = Array.isArray(data)
          ? { global: {}, local: {}, builtin: {}, user: {}, repo: {} }
          : {
              global: data?.global ?? {},
              local: data?.local ?? {},
              builtin: data?.builtin ?? {},
              user: data?.user ?? {},
              repo: data?.repo ?? {},
            };
        setSkills(normalized);
        setLoading(false);

      } catch (error) {
        console.error('[SkillsSettings] Failed to parse skills:', error);
        setLoading(false);
      }
    };

    // Register callback: import result
    window.skillImportResult = (jsonStr: string) => {
      try {
        const result = JSON.parse(jsonStr);
        if (result.success) {
          const count = result.count || 0;
          const total = result.total || 0;
          if (result.errors && result.errors.length > 0) {
            addToast(t('skills.importPartialSuccess', { count, total }), 'warning');
          } else if (count === 1) {
            addToast(t('skills.importSuccessOne'), 'success');
          } else if (count > 1) {
            addToast(t('skills.importSuccess', { count }), 'success');
          }
          // Reload
          loadSkills();
        } else {
          const detail = result.error || (Array.isArray(result.errors) && result.errors[0]) || '';
          addToast(detail || t('skills.importFailed'), 'error');
        }
      } catch (error) {
        console.error('[SkillsSettings] Failed to parse import result:', error);
      }
    };

    // Register callback: delete result
    window.skillDeleteResult = (jsonStr: string) => {
      try {
        const result = JSON.parse(jsonStr);
        if (result.success) {
          addToast(t('skills.deleteSuccess'), 'success');
          loadSkills();
        } else {
          addToast(result.error || t('skills.deleteFailed'), 'error');
        }
      } catch (error) {
        console.error('[SkillsSettings] Failed to parse delete result:', error);
      }
    };

    // Register callback: enable/disable result
    window.skillToggleResult = (jsonStr: string) => {
      try {
        const result = JSON.parse(jsonStr);
        // Remove in-progress state
        setTogglingSkills(prev => {
          const newSet = new Set(prev);
          const key = result.skillId || result.name;
          if (key) {
            newSet.forEach(id => {
              if (id.endsWith(`-${key}`) || id.endsWith(`-${key}-disabled`)) {
                newSet.delete(id);
              }
            });
          }
          return newSet;
        });

        if (result.success) {
          addToast(result.enabled ? t('skills.enableSuccess', { name: result.name }) : t('skills.disableSuccess', { name: result.name }), 'success');
          loadSkills();
        } else {
          if (result.conflict) {
            addToast(t('skills.operationFailed', { error: result.error }), 'warning');
          } else {
            addToast(result.error || t('skills.operationError'), 'error');
          }
        }
      } catch (error) {
        console.error('[SkillsSettings] Failed to parse toggle result:', error);
        setTogglingSkills(new Set()); // Clear on error
      }
    };

    // Load Skills
    loadSkills();

    // Close dropdown when clicking outside
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('click', handleClickOutside);

    return () => {
      window.updateSkills = undefined;
      window.skillImportResult = undefined;
      window.skillDeleteResult = undefined;
      window.skillToggleResult = undefined;
      document.removeEventListener('click', handleClickOutside);
    };
  }, [loadSkills, addToast]);

  // Auto-refresh when provider changes (skip initial mount — handled by init useEffect above)
  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    setCurrentFilter('all');
    loadSkills();
  }, [loadSkills]);

  // Toggle expand state (accordion behavior)
  const toggleExpand = (skillId: string) => {
    const newExpanded = new Set<string>();
    if (!expandedSkills.has(skillId)) {
      newExpanded.add(skillId);
    }
    setExpandedSkills(newExpanded);
  };

  // Refresh
  const handleRefresh = () => {
    loadSkills();
    addToast(t('skills.refreshed'), 'success');
  };

  // Import Skill
  const handleImport = (scope: SkillScope) => {
    setShowDropdown(false);
    sendToJava('import_skill', { scope });
  };

  // Get the primary/secondary scope values
  const primaryScope: SkillScope = 'global';
  const secondaryScope: SkillScope = 'local';

  // Open in editor
  const handleOpen = (skill: Skill) => {
    sendToJava('open_skill', { path: skill.path });
  };

  // Delete Skill
  const handleDelete = (skill: Skill) => {
    setDeletingSkill(skill);
    setShowConfirmDialog(true);
  };

  // Confirm deletion
  const confirmDelete = () => {
    if (deletingSkill) {
      sendToJava('delete_skill', {
        skillId: deletingSkill.skillId || deletingSkill.name,
        name: deletingSkill.name,
        path: deletingSkill.path,
        scope: deletingSkill.scope,
        enabled: deletingSkill.enabled,
      });
      setExpandedSkills((prev) => {
        const newSet = new Set(prev);
        newSet.delete(deletingSkill.id);
        return newSet;
      });
    }
    setShowConfirmDialog(false);
    setDeletingSkill(null);
  };

  // Cancel deletion
  const cancelDelete = () => {
    setShowConfirmDialog(false);
    setDeletingSkill(null);
  };

  // Enable/disable Skill
  const handleToggle = (skill: Skill, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent triggering card expand
    if (togglingSkills.has(skill.id)) return; // Prevent duplicate clicks

    setTogglingSkills(prev => new Set(prev).add(skill.id));
    sendToJava('toggle_skill', {
      skillId: skill.skillId || skill.name,
      name: skill.name,
      path: skill.path,
      scope: skill.scope,
      enabled: skill.enabled,
    });
  };

  const handleCopyPath = useCallback(async (skill: Skill) => {
    const ok = await copyToClipboard(skill.path);
    addToast(ok ? t('skills.pathCopied', { defaultValue: '已复制路径' }) : t('common.copyFailed', { defaultValue: '复制失败' }), ok ? 'success' : 'error');
  }, [addToast, t]);

  const handleCopyId = useCallback(async (skill: Skill) => {
    const ok = await copyToClipboard(skill.skillId || skill.id);
    addToast(ok ? t('skills.idCopied', { defaultValue: '已复制 ID' }) : t('common.copyFailed', { defaultValue: '复制失败' }), ok ? 'success' : 'error');
  }, [addToast, t]);

  // Scope label mapping for readable badge text
  const scopeLabelMap: Record<string, string> = {
    user: t('skills.user'),
    repo: t('skills.repo'),
    global: t('chat.global'),
    local: t('chat.localProject'),
    builtin: t('skills.builtin', { defaultValue: '内置' }),
  };

  return (
    <div className="skills-settings-section">
      {/* Clean single-line header (strictly matching approved design) */}
      <div className="skills-v2-header">
        <div className="skills-v2-status-summary">
          <span className="skills-v2-status-dot-accent" />
          <span className="skills-v2-status-text">
            <strong>{loadedCount}</strong> / {totalCount} {t('skills.runtimeLoaded', { defaultValue: '运行态已加载' })}
          </span>
          <button
            type="button"
            className="skills-v2-info-btn"
            onClick={() => setShowHelpDialog(true)}
            data-tooltip={t('skills.whatIsSkills')}
            aria-label={t('skills.whatIsSkills')}
          >
            <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
          </button>
        </div>

        <div className="skills-v2-toolbar">
          <div className="skills-v2-dropdown" ref={dropdownRef}>
            <button
              type="button"
              className="skills-v2-ghost-btn"
              onClick={() => setShowDropdown(!showDropdown)}
              data-tooltip={t('skills.importSkill')}
            >
              <svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>{t('common.import', { defaultValue: '导入' })}</span>
            </button>
            {showDropdown && (
              <div className="dropdown-menu">
                <div className="dropdown-item" onClick={() => handleImport(primaryScope)}>
                  <span className="codicon codicon-globe"></span>
                  {t('skills.importGlobalSkill')}
                </div>
                <div className="dropdown-item" onClick={() => handleImport(secondaryScope)}>
                  <span className="codicon codicon-desktop-download"></span>
                  {t('skills.importLocalSkill')}
                </div>
              </div>
            )}
          </div>
          <span className="skills-v2-divider" />
          <button
            type="button"
            className="skills-v2-icon-btn"
            onClick={handleRefresh}
            disabled={loading}
            data-tooltip={t('chat.refresh')}
            aria-label={t('chat.refresh')}
          >
            <svg className={loading ? 'skills-v2-spin' : ''} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
          </button>
        </div>
      </div>

      {/* Scope segmented filter + search row (no enabled/disabled filter buttons) */}
      <div className="skills-v2-filter-row">
        <div className="skills-v2-segmented" role="tablist">
          <button
            type="button"
            className={`skills-v2-seg-btn ${currentFilter === 'all' ? 'active' : ''}`}
            role="tab"
            aria-selected={currentFilter === 'all'}
            onClick={() => setCurrentFilter('all')}
          >
            {t('skills.all')}
          </button>
          <button
            type="button"
            className={`skills-v2-seg-btn ${currentFilter === 'global' ? 'active' : ''}`}
            role="tab"
            aria-selected={currentFilter === 'global'}
            onClick={() => setCurrentFilter('global')}
          >
            {t('skills.global')}
          </button>
          <button
            type="button"
            className={`skills-v2-seg-btn ${currentFilter === 'local' ? 'active' : ''}`}
            role="tab"
            aria-selected={currentFilter === 'local'}
            onClick={() => setCurrentFilter('local')}
          >
            {t('skills.local')}
          </button>
          <button
            type="button"
            className={`skills-v2-seg-btn ${currentFilter === 'builtin' ? 'active' : ''}`}
            role="tab"
            aria-selected={currentFilter === 'builtin'}
            onClick={() => setCurrentFilter('builtin')}
          >
            {t('skills.builtin', { defaultValue: '内置' })}
          </button>
        </div>

        <div className="skills-v2-search">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            type="text"
            placeholder={t('skills.searchPlaceholderWithPath', { defaultValue: '搜索名称、描述或路径…' })}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Single grouped list container (matches approved design) */}
      {filteredSkills.length > 0 ? (
        <div className="skills-v2-group">
          {filteredSkills.map((skill, idx) => {
            const isExpanded = expandedSkills.has(skill.id);
            const isToggling = togglingSkills.has(skill.id);
            const isReadonly = Boolean(skill.readonly || skill.scope === 'builtin' || skill.path.startsWith('skill://'));
            return (
              <div
                key={skill.id}
                className={`skills-v2-row ${idx === 0 ? 'is-first' : ''} ${!skill.enabled ? 'is-disabled' : ''}`}
              >
                <div className="skills-v2-top" onClick={() => toggleExpand(skill.id)}>
                  <div className="skills-v2-row-left">
                    <span className={`skills-v2-dot ${skill.enabled ? 'is-enabled' : ''}`} />
                    <div className="skills-v2-meta">
                      <div className="skills-v2-title-row">
                        <span className="skills-v2-name">{skill.name}</span>
                        <span className={`skills-v2-scope-tag is-${skill.scope === 'builtin' ? 'builtin' : (skill.scope === 'local' || skill.scope === 'repo' ? 'local' : 'global')}`}>
                          {scopeLabelMap[skill.scope] || skill.scope}
                        </span>
                      </div>
                      <div className="skills-v2-desc" data-tooltip={skill.description || skill.path}>
                        {skill.description || skill.path}
                      </div>
                    </div>
                  </div>

                  <div className="skills-v2-row-right">
                    {isReadonly ? (
                      <span className="skills-v2-readonly-pill">
                        {t('skills.readonly', { defaultValue: '只读' })}
                      </span>
                    ) : (
                      <label
                        className={`toggle-switch ${isToggling ? 'is-loading' : ''}`}
                        onClick={(e) => e.stopPropagation()}
                        data-tooltip={skill.enabled ? t('chat.clickToDisable') : t('chat.clickToEnable')}
                      >
                        <input
                          type="checkbox"
                          checked={skill.enabled}
                          disabled={isToggling}
                          onChange={(e) => handleToggle(skill, e as unknown as React.MouseEvent)}
                        />
                        <span className="toggle-slider"></span>
                      </label>
                    )}
                    <svg
                      className={`skills-v2-chevron ${isExpanded ? 'is-open' : ''}`}
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </div>
                </div>

                {isExpanded && (
                  <div className="skills-v2-actions is-stacked" onClick={(e) => e.stopPropagation()}>
                    <div className="skills-v2-path" data-tooltip={skill.path}>{skill.path}</div>
                    <div className="skills-v2-actions-bar">
                      {isReadonly ? (
                        <>
                          <button
                            type="button"
                            className="skills-v2-ghost-btn"
                            onClick={() => handleCopyId(skill)}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="9" y="9" width="13" height="13" rx="2" />
                              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                            </svg>
                            <span>{t('skills.copyId', { defaultValue: '复制 ID' })}</span>
                          </button>
                          <span className="skills-v2-readonly-note">
                            {t('skills.builtinReadonlyNote', { defaultValue: 'OpenCode 内置，不支持修改或删除' })}
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="skills-v2-actions-left">
                            <button
                              type="button"
                              className="skills-v2-ghost-btn"
                              onClick={() => handleOpen(skill)}
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                              </svg>
                              <span>{t('common.edit')}</span>
                            </button>
                            <button
                              type="button"
                              className="skills-v2-ghost-btn"
                              onClick={() => handleCopyPath(skill)}
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="9" y="9" width="13" height="13" rx="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                              </svg>
                              <span>{t('skills.copyPath', { defaultValue: '复制路径' })}</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            className="skills-v2-ghost-btn is-danger"
                            onClick={() => handleDelete(skill)}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                            <span>{t('common.delete')}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Empty state */}
      {filteredSkills.length === 0 && !loading && (
        <div className="empty-state">
          <span className="codicon codicon-extensions"></span>
          <p>{t('skills.noMatchingSkills')}</p>
          <p className="hint">{t('skills.importHint')}</p>
        </div>
      )}

      {/* Loading state */}
      {loading && filteredSkills.length === 0 && (
        <div className="loading-state">
          <span className="codicon codicon-loading codicon-modifier-spin"></span>
          <p>{t('common.loading')}</p>
        </div>
      )}

      {/* Dialogs */}
      {showHelpDialog && (
        <SkillHelpDialog onClose={() => setShowHelpDialog(false)} />
      )}

      {showConfirmDialog && deletingSkill && (
        <SkillConfirmDialog
          title={t('skills.deleteTitle')}
          message={t('skills.deleteMessage', {
            scope: (deletingSkill.scope === 'global') ? t('skills.deleteMessageGlobal') : t('skills.deleteMessageLocal'),
            name: deletingSkill.name
          })}
          confirmText={t('common.delete')}
          cancelText={t('common.cancel')}
          onConfirm={confirmDelete}
          onCancel={cancelDelete}
        />
      )}

      {/* Toast notifications */}
      <ToastContainer messages={toasts} onDismiss={dismissToast} />
    </div>
  );
}
