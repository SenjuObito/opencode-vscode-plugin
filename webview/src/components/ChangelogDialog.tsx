import { CodiconSvg } from './CodiconSvg';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChangelogEntry } from '../version/changelog';
import {
  ANNOUNCEMENT_LOCALES,
  type AnnouncementEntry,
  type AnnouncementLocale,
  type AnnouncementText,
} from '../version/announcements';
import { openBrowser } from '../utils/bridge';

interface ChangelogDialogProps {
  isOpen: boolean;
  onClose: () => void;
  entries: ChangelogEntry[];
  initialPage?: number;
  loading?: boolean;
  error?: string;
  /**
   * Hand-written announcements. When present they form the first page and the
   * release notes start on the second page.
   */
  announcements?: AnnouncementEntry[];
  /** Opens the plugin's support page (Settings → Community). */
  onOpenSupportPage?: () => void;
}

/**
 * Whether the UI language should prefer Chinese changelog content first.
 * Covers simplified (`zh`) and traditional (`zh-TW`) locales.
 */
function prefersChineseChangelog(language: string | undefined): boolean {
  if (!language) return false;
  return language === 'zh' || language === 'zh-TW' || language.startsWith('zh-') || language.startsWith('zh_');
}

/** Map an i18n language tag to a locale that has announcement text. */
function resolveAnnouncementLocale(language: string | undefined): AnnouncementLocale {
  if (!language) return 'en';
  const normalized = language.replace('_', '-').toLowerCase();
  if (normalized === 'zh-tw' || normalized === 'zh-hk' || normalized === 'zh-hant') return 'zh-TW';
  if (normalized === 'pt-br' || normalized === 'pt') return 'pt-BR';
  const base = normalized.split('-')[0];
  if (base === 'zh') return 'zh';
  return (ANNOUNCEMENT_LOCALES as readonly string[]).includes(base)
    ? (base as AnnouncementLocale)
    : 'en';
}

/**
 * Pick the announcement text for the active language. The record type requires
 * every supported locale, so this never should need the English fallback; the
 * fallback only keeps the dialog from rendering blank if a future entry is
 * malformed at runtime.
 */
function resolveAnnouncementText(
  text: AnnouncementText | undefined,
  language: string | undefined,
): string {
  if (!text) return '';
  return text[resolveAnnouncementLocale(language)] || text.en;
}

/**
 * Resolve content to display. Shows both EN and ZH when both exist,
 * ordered by the active UI language (Chinese first for zh / zh-TW).
 *
 * `entry` may be undefined when the entries list is empty or when the active
 * page is out of range (a long list replaced by a shorter one). Returning an
 * empty list lets the dialog render its empty state instead of throwing during
 * render and tearing down the whole webview.
 */
function resolveContent(entry: ChangelogEntry | undefined, language?: string): string[] {
  if (!entry || !entry.content) return [];
  const { en, zh } = entry.content;
  const parts: string[] = [];
  if (prefersChineseChangelog(language)) {
    if (zh) parts.push(zh);
    if (en) parts.push(en);
  } else {
    if (en) parts.push(en);
    if (zh) parts.push(zh);
  }
  return parts;
}

const INLINE_CODE_RE = /`([^`]+)`/g;
const BOLD_ITALIC_RE = /\*\*\*([^*]+)\*\*\*/g;
const BOLD_RE = /\*\*([^*]+)\*\*/g;
const ITALIC_RE = /\*([^*]+)\*/g;

/**
 * Apply inline markdown formatting: inline code, bold, italic, and bold-italic.
 * Must run after HTML escaping, which preserves `*` and backticks. The emphasis
 * patterns are matched longest-first so `***x***` is not swallowed by `**`/`*`.
 */
function renderInline(text: string): string {
  return escapeHtml(text)
    .replace(INLINE_CODE_RE, '<code>$1</code>')
    .replace(BOLD_ITALIC_RE, '<strong><em>$1</em></strong>')
    .replace(BOLD_RE, '<strong>$1</strong>')
    .replace(ITALIC_RE, '<em>$1</em>');
}

/**
 * Simple markdown-to-HTML renderer for changelog content.
 * Handles: headings, bullet lists, bold, italic, inline code, and emoji.
 */
function renderChangelogMarkdown(text: string): string {
  if (!text) return '';

  const lines = text.split('\n');
  const htmlParts: string[] = [];
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
      continue;
    }

    // Bullet list item
    if (trimmed.startsWith('- ')) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${renderInline(trimmed.substring(2))}</li>`);
      continue;
    }

    // Close list if not a bullet item
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }

    // Section heading (emoji prefix like ✨ Features, 🐛 Fixes, 🔧 Improvements)
    if (/^[✨🐛🔧🎉🚀💡⚡️🔥📦🛠️]/.test(trimmed)) {
      htmlParts.push(`<h4>${escapeHtml(trimmed)}</h4>`);
      continue;
    }

    // Priority label lines (P0/P1/P2 format from older changelogs)
    if (/^P\d/.test(trimmed)) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${escapeHtml(trimmed)}</li>`);
      continue;
    }

    // Plain text
    htmlParts.push(`<p>${renderInline(trimmed)}</p>`);
  }

  if (inList) {
    htmlParts.push('</ul>');
  }

  return htmlParts.join('\n');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const ChangelogDialog = ({
  isOpen,
  onClose,
  entries,
  initialPage = 0,
  loading = false,
  error,
  announcements = [],
  onOpenSupportPage,
}: ChangelogDialogProps) => {
  const { t, i18n } = useTranslation();
  const [currentPage, setCurrentPage] = useState(initialPage);
  const bodyRef = useRef<HTMLDivElement>(null);

  const hasAnnouncements = announcements.length > 0;
  const totalPages = entries.length + (hasAnnouncements ? 1 : 0);

  // Reset page when dialog opens
  useEffect(() => {
    if (isOpen) {
      setCurrentPage(initialPage);
    }
  }, [isOpen, initialPage]);

  // Keep the active page inside the list. The entries array can shrink
  // asynchronously (bundled changelog replaced by a shorter releases list) or
  // arrive empty (repo with no releases), which would otherwise leave
  // currentPage past the end and resolve to an undefined entry.
  useEffect(() => {
    if (currentPage < 0) {
      setCurrentPage(0);
    } else if (totalPages > 0 && currentPage > totalPages - 1) {
      setCurrentPage(totalPages - 1);
    }
  }, [currentPage, totalPages]);

  // A page can be much taller than the dialog; always start it at the top.
  useEffect(() => {
    if (isOpen && bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [isOpen, currentPage]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setCurrentPage(prev => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight' && totalPages > 0) {
        setCurrentPage(prev => Math.min(totalPages - 1, prev + 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, totalPages, onClose]);

  const handlePrev = useCallback(() => {
    setCurrentPage(prev => Math.max(0, prev - 1));
  }, []);

  const handleNext = useCallback(() => {
    // totalPages === 0 must not produce a negative page index.
    setCurrentPage(prev => (totalPages > 0 ? Math.min(totalPages - 1, prev + 1) : 0));
  }, [totalPages]);

  if (!isOpen) return null;

  // Defensive clamp: the effect above fixes the state, but this render may still
  // see a stale page (effects run after render), so never index blindly.
  const activePage = totalPages > 0 ? Math.min(Math.max(currentPage, 0), totalPages - 1) : -1;
  const showsAnnouncements = hasAnnouncements && activePage === 0;
  const entryIndex = activePage < 0 ? -1 : hasAnnouncements ? activePage - 1 : activePage;
  const entry = entryIndex >= 0 ? entries[entryIndex] : undefined;
  const contentParts = resolveContent(entry, i18n.language);
  const hasPrev = activePage > 0;
  const hasNext = activePage >= 0 && activePage < totalPages - 1;

  return (
    <div className="changelog-overlay">
      <div className="changelog-dialog">
        {/* Header */}
        <div className="changelog-header">
          <div className="changelog-title-area">
            <h3>
              {showsAnnouncements
                ? t('changelog.announcements', 'Announcements')
                : t('changelog.title')}
            </h3>
            {entry ? (
              <>
                {entry.version ? (
                  <span className="changelog-version-badge">v{entry.version}</span>
                ) : null}
                {entry.date ? <span className="changelog-date">{entry.date}</span> : null}
              </>
            ) : null}
          </div>
          <button className="changelog-close-btn" onClick={onClose} aria-label={t('common.close')}>
            <CodiconSvg name="close" className="codicon codicon-close" />
          </button>
        </div>

        {/* Body */}
        <div className="changelog-body" ref={bodyRef}>
          {showsAnnouncements ? (
            <div className="changelog-announcements">
              {announcements.map((announcement) => {
                const actions = (announcement.actions ?? []).filter(
                  (action) => action.kind === 'external' || !!onOpenSupportPage,
                );
                return (
                  <div className="changelog-announcement" key={announcement.id}>
                    <div className="changelog-announcement-title">
                      {resolveAnnouncementText(announcement.title, i18n.language)}
                    </div>
                    <div
                      className="changelog-content"
                      dangerouslySetInnerHTML={{
                        __html: renderChangelogMarkdown(
                          resolveAnnouncementText(announcement.content, i18n.language),
                        ),
                      }}
                    />
                    {actions.length > 0 && (
                      <div className="changelog-announcement-actions">
                        {actions.map((action, index) => (
                          <button
                            key={`${action.kind}-${index}`}
                            type="button"
                            className="changelog-announcement-link"
                            onClick={() => {
                              if (action.kind === 'support') {
                                onOpenSupportPage?.();
                                return;
                              }
                              if (action.url) {
                                openBrowser(action.url);
                              }
                            }}
                          >
                            {resolveAnnouncementText(action.label, i18n.language)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              {loading && entries.length === 0 && (
                <div className="changelog-loading">
                  <CodiconSvg name="loading" spin className="codicon codicon-loading" />
                  {t('changelog.loading', 'Loading release notes…')}
                </div>
              )}
              {error && !loading && (
                <div className="changelog-error">
                  {t('changelog.loadError', 'Could not load release notes')}: {error}
                </div>
              )}
              {!loading && !error && entries.length === 0 && !hasAnnouncements && (
                <div className="changelog-empty">
                  {t('changelog.empty', 'No release notes published yet')}
                </div>
              )}
              {!loading && entries.length > 0 && contentParts.length === 0 && (
                <div className="changelog-empty">
                  {t('changelog.emptyContent', 'This release has no notes')}
                </div>
              )}
              {entries.length > 0 && contentParts.map((part, idx) => (
                <div key={idx}>
                  {idx > 0 && <hr className="changelog-divider" />}
                  <div
                    className="changelog-content"
                    dangerouslySetInnerHTML={{ __html: renderChangelogMarkdown(part) }}
                  />
                </div>
              ))}
            </>
          )}
        </div>

        {/* Footer with pagination */}
        <div className="changelog-footer">
          <button
            className="changelog-nav-btn"
            onClick={handlePrev}
            disabled={!hasPrev}
            aria-label="Previous version"
          >
            <CodiconSvg name="chevron-left" className="codicon codicon-chevron-left" />
          </button>

          <div className="changelog-pagination">
            {totalPages === 0 ? null : totalPages <= 10 ? (
              <div className="changelog-dots">
                {Array.from({ length: totalPages }, (_, idx) => (
                  <button
                    key={idx}
                    className={`changelog-dot ${idx === activePage ? 'active' : ''}`}
                    onClick={() => setCurrentPage(idx)}
                    aria-label={`Page ${idx + 1}`}
                  />
                ))}
              </div>
            ) : (
              <span className="changelog-page-text">
                {t('changelog.page', { current: activePage + 1, total: totalPages })}
              </span>
            )}
          </div>

          <button
            className="changelog-nav-btn"
            onClick={handleNext}
            disabled={!hasNext}
            aria-label="Next version"
          >
            <CodiconSvg name="chevron-right" className="codicon codicon-chevron-right" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default ChangelogDialog;
