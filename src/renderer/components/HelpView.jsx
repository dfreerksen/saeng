import { memo, useState, useMemo, useRef, useEffect, useCallback } from 'react';
import Button from './utilities/Button.jsx';
import { useI18nT } from '../js/i18nContext.js';
import { useResultsAnnouncement } from '../js/useResultsAnnouncement.js';
import {
  HELP_DOCS,
  HELP_GROUPS,
  HOME_DOC,
  getDoc,
  renderDoc,
  resolveDocLink,
  searchDocs,
  docGitHubUrl,
} from '../js/helpDocs.js';

function findHeading(container, id) {
  if (!id) return null;
  return container.querySelector(`[id="${id.replace(/["\\]/g, '\\$&')}"]`);
}

export default memo(function HelpView({ locale }) {
  const t = useI18nT();
  // Navigation history: each entry is { path, anchor }. The last one is shown.
  const [history, setHistory] = useState([{ path: HOME_DOC, anchor: '' }]);
  const [query, setQuery] = useState('');
  const articleRef = useRef(null);
  // Set when a link inside the article is followed: the link is replaced (or,
  // for an in-page anchor, left behind), so focus moves to where it led.
  const moveFocusRef = useRef(false);

  const current = history[history.length - 1];
  const doc = getDoc(current.path) ?? getDoc(HOME_DOC);
  const html = useMemo(() => renderDoc(doc.source), [doc]);
  const results = useMemo(() => searchDocs(query), [query]);
  const isSearching = query.trim() !== '';
  const resultsAnnouncement = useResultsAnnouncement(
    query,
    !isSearching ? '' : results.length > 0 ? t('help.search.results', { count: results.length }) : t('help.search.noResults')
  );

  // Scroll to the requested heading, or to the top when opening a doc.
  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    const heading = findHeading(article, current.anchor);
    if (heading && typeof heading.scrollIntoView === 'function') {
      heading.scrollIntoView({ block: 'start' });
    } else {
      const scroller = article.closest('.content');
      if (scroller) scroller.scrollTop = 0;
    }
    // Following a link in the article replaces the content under keyboard
    // focus, which would otherwise drop to the top of the window. Put focus
    // where the link led instead: the target heading, or the new article.
    if (moveFocusRef.current) {
      moveFocusRef.current = false;
      const target = heading ?? article;
      if (target !== article) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
  }, [current]);

  const navigate = useCallback((path, anchor = '') => {
    setHistory((prev) => [...prev, { path, anchor }]);
  }, []);

  const goBack = useCallback(() => {
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const openDoc = useCallback((path) => {
    navigate(path);
    setQuery('');
  }, [navigate]);

  // Links inside a doc: other docs and in-page anchors open here; anything
  // else opens in the system browser. Absolute http(s) links are left to
  // App's document-level external-link handler.
  const handleArticleClick = useCallback((e) => {
    const link = e.target.closest('a[href]');
    if (!link) return;
    const href = link.getAttribute('href');
    const resolved = resolveDocLink(current.path, href);
    if (resolved?.type === 'external' && /^https?:\/\//i.test(href)) return;
    e.preventDefault();
    if (!resolved) return;
    if (resolved.type === 'external') {
      window.electronAPI.app.openExternal(resolved.url);
    } else if (resolved.type === 'doc') {
      moveFocusRef.current = true;
      navigate(resolved.path, resolved.anchor);
    } else {
      moveFocusRef.current = true;
      navigate(current.path, resolved.anchor);
    }
  }, [current.path, navigate]);

  const handleOpenOnGitHub = useCallback(() => {
    window.electronAPI.app.openExternal(docGitHubUrl(doc.path));
  }, [doc.path]);

  function renderNavItem(item) {
    return (
      <li key={item.path}>
        <button
          type="button"
          className={`help-nav-item${item.path === doc.path ? ' active' : ''}`}
          aria-current={item.path === doc.path ? 'page' : undefined}
          lang="en"
          onClick={() => openDoc(item.path)}
        >
          {item.title}
        </button>
      </li>
    );
  }

  return (
    <div className="view active" id="view-help">
      <header className="container-fluid p-0 mb-3">
        <div className="d-flex justify-content-between align-items-center">
          <div>
            <h1 className="h4 m-0">
              <i className="bi bi-question-circle me-2" aria-hidden="true" />
              {t('help.title')}
            </h1>
            <p className="subtitle h6">{t('help.subtitle')}</p>
          </div>
          <div className="d-flex gap-2">
            <Button
              variant="secondary"
              outline
              size="sm"
              onClick={goBack}
              disabled={history.length < 2}
            >
              <i className="bi bi-arrow-left me-1 help-back-icon" />
              {t('help.back')}
            </Button>
            <Button variant="secondary" outline size="sm" onClick={handleOpenOnGitHub}>
              <i className="bi bi-github me-1" />
              {t('help.openOnGitHub')}
            </Button>
          </div>
        </div>
      </header>

      {locale && locale !== 'en' && (
        <div className="help-language-note">
          <i className="bi bi-translate me-2" />
          {t('help.englishOnly')}
        </div>
      )}

      <div className="help-layout">
        <aside className="help-nav">
          <input
            type="search"
            className="form-control form-control-sm help-search"
            placeholder={t('help.search.placeholder')}
            aria-label={t('help.search.placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {/* Reads out the number of matching articles; see useResultsAnnouncement. */}
          <div className="visually-hidden" role="status">{resultsAnnouncement}</div>
          {isSearching ? (
            results.length > 0 ? (
              <ul className="help-nav-list">{results.map(renderNavItem)}</ul>
            ) : (
              <p className="help-no-results">{t('help.search.noResults')}</p>
            )
          ) : (
            HELP_GROUPS.map((group) => (
              <div key={group} className="help-nav-group">
                <div className="help-nav-group-title" role="heading" aria-level="2">{t(`help.group.${group}`)}</div>
                <ul className="help-nav-list">
                  {HELP_DOCS.filter((item) => item.group === group).map(renderNavItem)}
                </ul>
              </div>
            ))
          )}
        </aside>

        {/* Docs are bundled from this repo's docs/ folder at build time, not user input. */}
        <article
          ref={articleRef}
          className="help-doc"
          tabIndex={-1}
          lang="en"
          dir="ltr"
          onClick={handleArticleClick}
          // eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
});
