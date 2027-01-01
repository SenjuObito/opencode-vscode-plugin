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
import { requestProjectStats, useProjectStats } from '../version/projectStatsStore';
import walletImage from '../assets/images/wallet.png';
import walletAlipayImage from '../assets/images/wallet-alipay.png';
import walletPaypalImage from '../assets/images/wallet-paypal.png';
import SponsorsSection from './SponsorsSection/SponsorsSection';
import FireworksLayer, { type FireworksHandle } from './SponsorsSection/FireworksLayer';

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
  onOpenSupportPage: _onOpenSupportPage,
}: ChangelogDialogProps) => {
  const { t, i18n } = useTranslation();
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [showSupportView, setShowSupportView] = useState(false);
  const [starred, setStarred] = useState(false);
  const [isPlaqueOpen, setIsPlaqueOpen] = useState(false);
  const [showEmptyChangelog, setShowEmptyChangelog] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fireworksRef = useRef<FireworksHandle>(null);
  const stats = useProjectStats();

  const hasAnnouncements = announcements.length > 0;
  const changelogPageCount = entries.length > 0 ? entries.length : (hasAnnouncements ? 1 : 0);
  const totalPages = changelogPageCount + (hasAnnouncements ? 1 : 0);

  // Reset page when dialog opens and fetch live stats for the announcement card.
  useEffect(() => {
    if (isOpen) {
      setCurrentPage(initialPage);
      setShowSupportView(false);
      setStarred(false);
      setIsPlaqueOpen(false);
      setShowEmptyChangelog(false);
      if (hasAnnouncements) {
        requestProjectStats();
      }
    }
  }, [isOpen, initialPage, hasAnnouncements]);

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
      if (isPlaqueOpen) return;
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
  }, [isOpen, totalPages, onClose, isPlaqueOpen]);

  const handlePrev = useCallback(() => {
    setCurrentPage(prev => Math.max(0, prev - 1));
  }, []);

  const handleNext = useCallback(() => {
    // totalPages === 0 must not produce a negative page index.
    setCurrentPage(prev => (totalPages > 0 ? Math.min(totalPages - 1, prev + 1) : 0));
  }, [totalPages]);

  const celebrateAt = useCallback((x: number, y: number, count?: number) => {
    fireworksRef.current?.burst(x, y, count);
  }, []);

  if (!isOpen) return null;

  // Defensive clamp: the effect above fixes the state, but this render may still
  // see a stale page (effects run after render), so never index blindly.
  const activePage = totalPages > 0 ? Math.min(Math.max(currentPage, 0), totalPages - 1) : -1;
  const showsAnnouncements = hasAnnouncements && activePage === 0 && !showEmptyChangelog;
  const entryIndex = activePage < 0 ? -1 : hasAnnouncements ? activePage - 1 : activePage;
  const entry = entryIndex >= 0 ? entries[entryIndex] : undefined;
  const contentParts = resolveContent(entry, i18n.language);
  const hasPrev = activePage > 0;
  const hasNext = activePage >= 0 && activePage < totalPages - 1;
  const hasLiveStats = stats.downloads !== undefined || stats.stars !== undefined;
  const starRatioPercent = stats.downloads && stats.downloads > 0 && stats.stars !== undefined
    ? Math.max(2, Math.min(100, (stats.stars / stats.downloads) * 100))
    : undefined;
  const starRateText = stats.downloads && stats.downloads > 0 && stats.stars !== undefined
    ? `${((stats.stars / stats.downloads) * 100).toFixed(1)}%`
    : undefined;
  const starActionUrl = announcements
    .flatMap((item) => item.actions ?? [])
    .find((action) => action.kind === 'external' && action.url)?.url;

  const headerTitle = showSupportView
    ? t('changelog.supportTitle', 'Support OpenCode Buddy')
    : showsAnnouncements
      ? t('changelog.announcements', 'Announcements')
      : t('changelog.title');
  const headerSubtitle = showSupportView
    ? t('changelog.supportSubtitle', 'Every bit of support truly matters')
    : showsAnnouncements
      ? t('changelog.announcementSubtitle', 'If this plugin has saved you time')
      : undefined;

  return (
    <div
      className="changelog-overlay"
      onClick={(e) => {
        if (!showsAnnouncements || showSupportView) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('.changelog-footer, .changelog-header-shell, .changelog-announcement-actions')) {
          return;
        }
        celebrateAt(e.clientX, e.clientY, 40);
      }}
    >
      <FireworksLayer ref={fireworksRef} />
      <div className="changelog-dialog">
        {/* Header */}
        <div className="changelog-header-shell">
          <div className="changelog-header">
            <div className="changelog-title-area">
              <div className="changelog-hero-icon" aria-hidden="true">
                <CodiconSvg
                  name={showSupportView ? 'heart' : showsAnnouncements ? 'sparkle' : 'history'}
                  className={`codicon codicon-${showSupportView ? 'heart' : showsAnnouncements ? 'sparkle' : 'history'}`}
                />
              </div>
              <div className="changelog-title-stack">
                <div className="changelog-title-row">
                  <h3>{headerTitle}</h3>
                  {!showSupportView && !showsAnnouncements && entry?.version ? (
                    <span className="changelog-version-badge">v{entry.version}</span>
                  ) : null}
                  {!showSupportView && !showsAnnouncements && entry?.date ? (
                    <span className="changelog-date">{entry.date}</span>
                  ) : null}
                </div>
                {headerSubtitle ? <p className="changelog-header-subtitle">{headerSubtitle}</p> : null}
              </div>
            </div>
            <button className="changelog-close-btn" onClick={onClose} aria-label={t('common.close')}>
              <CodiconSvg name="close" className="codicon codicon-close" />
            </button>
          </div>
          <div className="changelog-header-hairline" aria-hidden="true" />
        </div>

        {/* Body */}
        <div className="changelog-body" ref={bodyRef}>
          {showSupportView ? (
            <div className="changelog-support-view">
              <p className="changelog-support-tip">
                {t(
                  'changelog.supportTip',
                  'Scan to support anytime — also available in Settings → Support.',
                )}
              </p>
              <div className="changelog-qr-grid">
                <div className="changelog-qr-card">
                  <img src={walletImage} alt={t('settings.communityQrAlt', 'WeChat Pay')} />
                  <span>{t('changelog.payWechat', 'WeChat Pay')}</span>
                </div>
                <div className="changelog-qr-card">
                  <img src={walletAlipayImage} alt={t('settings.communityQrAltAlipay', 'Alipay')} />
                  <span>{t('changelog.payAlipay', 'Alipay')}</span>
                </div>
                <div className="changelog-qr-card">
                  <img src={walletPaypalImage} alt={t('settings.communityQrAltPayPal', 'PayPal')} />
                  <span>PayPal</span>
                </div>
              </div>
              <div className="changelog-support-footer">
                <button
                  type="button"
                  className="changelog-btn changelog-btn-secondary"
                  onClick={() => setShowSupportView(false)}
                >
                  ← {t('changelog.backToAnnouncement', 'Back')}
                </button>
                {starActionUrl ? (
                  <button
                    type="button"
                    className="changelog-btn changelog-btn-star"
                    onClick={() => {
                      openBrowser(starActionUrl);
                      setStarred(true);
                    }}
                  >
                    <CodiconSvg name={starred ? 'check' : 'star-full'} className={`codicon codicon-${starred ? 'check' : 'star-full'}`} />
                    <span>
                      {starred
                        ? t('changelog.starOpened', 'Opened GitHub repo')
                        : t('changelog.starButton', 'Star on GitHub')}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : showsAnnouncements ? (
            <div className="changelog-announcements">
              {announcements.map((announcement) => {
                const actions = (announcement.actions ?? []).filter(
                  (action) => action.kind === 'external' || action.kind === 'support',
                );
                return (
                  <div className="changelog-announcement" key={announcement.id}>
                    <div className="changelog-announcement-title">
                      {resolveAnnouncementText(announcement.title, i18n.language)}
                    </div>
                    <div
                      className="changelog-content changelog-announcement-content"
                      dangerouslySetInnerHTML={{
                        __html: renderChangelogMarkdown(
                          resolveAnnouncementText(announcement.content, i18n.language),
                        ),
                      }}
                    />

                    {hasLiveStats ? (
                      <div className="changelog-stats-card">
                        <div className="changelog-stats-row">
                          {stats.downloads !== undefined ? (
                            <div className="changelog-stat-item">
                              <span className="changelog-stat-label">
                                {t('changelog.downloadsLabel', 'Downloads')}
                              </span>
                              <span className="changelog-stat-value">
                                {stats.downloads.toLocaleString()}
                              </span>
                            </div>
                          ) : null}
                          {stats.stars !== undefined ? (
                            <div className="changelog-stat-item align-end">
                              <span className="changelog-stat-label">
                                {t('changelog.starsLabel', 'GitHub Stars')}
                              </span>
                              <span className="changelog-stat-value is-star">
                                <CodiconSvg name="star-full" className="codicon codicon-star-full" />
                                {stats.stars.toLocaleString()}
                              </span>
                            </div>
                          ) : null}
                        </div>
                        {starRatioPercent !== undefined && starRateText ? (
                          <div className="changelog-stats-ratio">
                            <div className="changelog-stats-track">
                              <div
                                className="changelog-stats-fill"
                                style={{ width: `${starRatioPercent}%` }}
                              />
                            </div>
                            <div className="changelog-stats-caption">
                              <span>
                                {t('changelog.starRate', {
                                  defaultValue: 'Star rate {{rate}}',
                                  rate: starRateText,
                                })}
                              </span>
                              <span>
                                {t('changelog.starThanks', 'Thank you for every Star')}
                              </span>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {actions.length > 0 && (
                      <div className="changelog-announcement-actions">
                        {actions.map((action, index) => {
                          const isSupport = action.kind === 'support';
                          return (
                            <button
                              key={`${action.kind}-${index}`}
                              type="button"
                              className={`changelog-btn ${isSupport ? 'changelog-btn-primary' : 'changelog-btn-star'}`}
                              onClick={() => {
                                if (isSupport) {
                                  setShowSupportView(true);
                                  return;
                                }
                                if (action.url) {
                                  openBrowser(action.url);
                                  setStarred(true);
                                }
                              }}
                            >
                              <CodiconSvg
                                name={isSupport ? 'heart' : (starred ? 'check' : 'star-full')}
                                className={`codicon codicon-${isSupport ? 'heart' : (starred ? 'check' : 'star-full')}`}
                              />
                              <span>
                                {!isSupport && starred
                                  ? t('changelog.starOpened', 'Opened GitHub repo')
                                  : resolveAnnouncementText(action.label, i18n.language)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {starred ? (
                      <div className="changelog-star-feedback">
                        {t(
                          'changelog.starFeedback',
                          'Opened the GitHub repository in your browser. Thank you!',
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}

              <SponsorsSection
                entries={entries}
                onCelebrate={celebrateAt}
                onPlaqueOpenChange={setIsPlaqueOpen}
              />
            </div>
          ) : (
            <>
              {loading && entries.length === 0 && (
                <div className="changelog-loading">
                  <CodiconSvg name="loading" spin className="codicon codicon-loading" />
                  {t('changelog.loading', 'Loading release notes…')}
                </div>
              )}
              {error && !loading && entries.length === 0 && (
                <div className="changelog-error">
                  {t('changelog.loadError', 'Could not load release notes')}: {error}
                </div>
              )}
              {!loading && !error && entries.length === 0 && (!hasAnnouncements || showEmptyChangelog) && (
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

        {/* Footer with tab switch & pagination */}
        {!showSupportView ? (
          <div className="changelog-footer">
            {hasAnnouncements ? (
              <div className="changelog-tabs" role="tablist">
                <button
                  type="button"
                  className={`changelog-tab-btn ${showsAnnouncements ? 'active' : ''}`}
                  onClick={() => {
                    setShowEmptyChangelog(false);
                    setCurrentPage(0);
                  }}
                >
                  {t('changelog.announcements', 'Announcements')}
                </button>
                <button
                  type="button"
                  className={`changelog-tab-btn ${!showsAnnouncements ? 'active' : ''}`}
                  onClick={() => {
                    if (entries.length > 0) {
                      setShowEmptyChangelog(false);
                      setCurrentPage(1);
                    } else {
                      setShowEmptyChangelog(true);
                      setCurrentPage(1);
                    }
                  }}
                >
                  {t('changelog.tabChangelog', 'Changelog')}
                </button>
              </div>
            ) : (
              <button
                className="changelog-nav-btn"
                onClick={handlePrev}
                disabled={!hasPrev}
                aria-label="Previous version"
              >
                <CodiconSvg name="chevron-left" className="codicon codicon-chevron-left" />
              </button>
            )}

            <div className="changelog-pagination">
              {!hasAnnouncements && totalPages > 0 && totalPages <= 10 ? (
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
              ) : !showsAnnouncements && totalPages > 0 ? (
                <span className="changelog-page-text">
                  {t('changelog.page', { current: activePage + 1, total: totalPages })}
                </span>
              ) : null}
            </div>

            <div className="changelog-footer-nav">
              {hasAnnouncements && !showsAnnouncements ? (
                <>
                  <button
                    className="changelog-nav-btn"
                    onClick={handlePrev}
                    disabled={!hasPrev}
                    aria-label="Previous version"
                  >
                    <CodiconSvg name="chevron-left" className="codicon codicon-chevron-left" />
                  </button>
                  <button
                    className="changelog-nav-btn"
                    onClick={handleNext}
                    disabled={!hasNext}
                    aria-label="Next version"
                  >
                    <CodiconSvg name="chevron-right" className="codicon codicon-chevron-right" />
                  </button>
                </>
              ) : (
                <button
                  className="changelog-btn changelog-btn-secondary"
                  onClick={() => {
                    if (showsAnnouncements) {
                      setShowEmptyChangelog(entries.length === 0);
                      handleNext();
                    } else {
                      setShowEmptyChangelog(false);
                      handlePrev();
                    }
                  }}
                  disabled={showsAnnouncements ? !hasNext : !hasPrev}
                >
                  {showsAnnouncements
                    ? `${t('changelog.tabChangelog', 'Changelog')} →`
                    : `← ${t('changelog.announcements', 'Announcements')}`}
                </button>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default ChangelogDialog;
