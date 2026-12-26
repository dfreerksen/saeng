import { memo, useState, useMemo, useRef } from 'react';
import { FILTER_TABS, matchesFilter } from '../js/logFilter.js';
import { statusBadgeClass } from '../js/utils.js';
import Button from './utilities/Button.jsx';
import Tooltip from './utilities/Tooltip.jsx';
import LogDetailPanel from './LogDetailPanel.jsx';
import { useI18nT } from '../js/i18nContext.js';
import { useResultsAnnouncement } from '../js/useResultsAnnouncement.js';

function matchHeaders(headers, q) {
  if (!headers) return false;
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase().includes(q)) return true;
    const v = Array.isArray(value) ? value.join(', ') : String(value);
    if (v.toLowerCase().includes(q)) return true;
  }
  return false;
}

export default memo(function LogView({ entries: liveEntries, onClear, onExportHar, onConvertToMock, settings }) {
  const t = useI18nT();
  // Pausing freezes the list so new requests don't shift the rows while
  // someone is reading or tabbing through them (WCAG 2.2.2). New requests
  // are still recorded and appear on resume; only the count is shown meanwhile.
  const [pausedEntries, setPausedEntries] = useState(null);
  const paused = pausedEntries !== null;
  // Clear empties the log while paused too (adjust-state-during-render).
  if (paused && liveEntries.length === 0 && pausedEntries.length > 0) {
    setPausedEntries([]);
  }
  const entries = paused ? pausedEntries : liveEntries;
  const newWhilePaused = useMemo(() => {
    if (!paused) return 0;
    const shown = new Set(pausedEntries.map((e) => e.id));
    return liveEntries.filter((e) => !shown.has(e.id)).length;
  }, [paused, pausedEntries, liveEntries]);
  const togglePaused = () => setPausedEntries(paused ? null : liveEntries);
  const [selectedId, setSelectedId] = useState(null);
  const [activeFilter, setActiveFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [detailTab, setDetailTab] = useState('general');

  const filteredEntries = useMemo(() => {
    let result = activeFilter === 'all' ? entries : entries.filter((e) => matchesFilter(e, activeFilter));
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter((e) =>
        (e.hostname && e.hostname.toLowerCase().includes(q)) ||
        (e.path && e.path.toLowerCase().includes(q)) ||
        (e.method && e.method.toLowerCase().includes(q)) ||
        (e.status != null && String(e.status).includes(q)) ||
        matchHeaders(e.requestHeaders, q) ||
        matchHeaders(e.responseHeaders, q) ||
        (e.responseBody && e.responseBody.toLowerCase().includes(q))
      );
    }
    return result;
  }, [entries, activeFilter, searchQuery]);

  const reversedEntries = useMemo(() => [...filteredEntries].reverse(), [filteredEntries]);

  const resultsAnnouncement = useResultsAnnouncement(
    `${activeFilter}\u0000${searchQuery}`,
    filteredEntries.length > 0
      ? t('log.results', { count: filteredEntries.length })
      : t(searchQuery ? 'log.searchEmpty' : 'log.filterEmpty')
  );

  const selectedEntry = useMemo(
    () => selectedId != null ? entries.find((e) => e.id === selectedId) ?? null : null,
    [entries, selectedId]
  );

  // Each request's row button, so focus can go back to it when its details close.
  const rowButtonsRef = useRef(new Map());

  function closeDetails() {
    const button = rowButtonsRef.current.get(selectedId);
    setSelectedId(null);
    // The close button disappears with the panel; without this, keyboard focus
    // would drop to the top of the window.
    button?.focus();
  }

  function selectEntry(id) {
    if (selectedId === id) {
      setSelectedId(null);
    } else {
      setSelectedId(id);
      setDetailTab('general');
    }
  }

  return (
    <div className="view active" id="view-log">
      <header className="container-fluid p-0 mb-3">
        <div className="d-flex justify-content-between align-items-center">
          <div>
            <h1 className="h4 m-0">
              <i className="bi bi-list-columns-reverse me-2" aria-hidden="true" />
              {t('log.title')}
            </h1>
            <p className="subtitle h6">{t('log.subtitle')}</p>
          </div>
          <div className="btn-group" role="group" aria-label={t('mappings.table.actions')}>
            <Tooltip title={paused ? t('log.actions.resume') : t('log.actions.pause')}>
              <Button
                variant="secondary"
                outline
                className="btn-log-pause"
                active={paused}
                onClick={togglePaused}
              >
                <i className={`bi ${paused ? 'bi-play-fill' : 'bi-pause-fill'}`} aria-hidden="true" />
                <span className="ms-2 btn-label-lg">{paused ? t('log.actions.resume') : t('log.actions.pause')}</span>
                {paused && newWhilePaused > 0 && (
                  <span className="badge badge-status-pending ms-2">{t('log.paused.newCount', { count: newWhilePaused })}</span>
                )}
              </Button>
            </Tooltip>
            <Tooltip title={t('log.actions.exportHar')}>
              <Button variant="secondary" outline onClick={onExportHar} disabled={liveEntries.length === 0}>
                <i className="bi bi-download" />
                <span className="ms-2 btn-label-lg">{t('log.actions.exportHar')}</span>
              </Button>
            </Tooltip>
            <Tooltip title={t('log.actions.clear')}>
              <Button variant="secondary" outline onClick={onClear} disabled={liveEntries.length === 0}>
                <i className="bi bi-trash" />
                <span className="ms-2 btn-label-lg">{t('log.actions.clear')}</span>
              </Button>
            </Tooltip>
          </div>
        </div>
      </header>

      <div className="log-search-bar">
        <i className="bi bi-search log-search-icon" aria-hidden="true" />
        <input
          type="text"
          className="log-search-input"
          aria-label={t('log.search.placeholder')}
          placeholder={t('log.search.placeholder')}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        {searchQuery && (
          <button className="log-search-clear" onClick={() => setSearchQuery('')} aria-label={t('log.search.clear')}>
            <i className="bi bi-x-lg" />
          </button>
        )}
      </div>

      <div className="log-filter-bar" role="group" aria-label={t('log.filter.label')}>
        {FILTER_TABS.map((f) => (
          <button
            key={f}
            type="button"
            className={`log-filter-btn${activeFilter === f ? ' active' : ''}`}
            aria-pressed={activeFilter === f}
            onClick={() => setActiveFilter(f)}
          >
            {t(`log.filter.${f}`)}
          </button>
        ))}
      </div>

      {/* Reads out what a search or filter change did; see useResultsAnnouncement. */}
      <div className="visually-hidden" role="status">{resultsAnnouncement}</div>

      {entries.length === 0 ? (
        <div className="empty-state" id="logEmptyState">
          <i className="bi bi-list-columns-reverse fs-1" />
          <div className="empty-state-text">{t('log.empty')}</div>
          <div className="empty-state-hint">{t('log.emptyHint')}</div>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="empty-state">
          <i className={`bi ${searchQuery ? 'bi-search' : 'bi-funnel'} fs-1`} />
          <div className="empty-state-text">{t(searchQuery ? 'log.searchEmpty' : 'log.filterEmpty')}</div>
        </div>
      ) : (
        <div className="log-devtools">
          <div className="log-request-list">
            <table className="table table-borderless table-hover log-table" id="logTable">
              <thead>
                <tr>
                  <th scope="col">{t('log.table.method')}</th>
                  <th scope="col">{t('log.table.host')}</th>
                  <th scope="col">{t('log.table.path')}</th>
                  <th scope="col">{t('log.table.status')}</th>
                  <th scope="col" className="text-end">{t('log.table.latency')}</th>
                </tr>
              </thead>
              <tbody>
                {reversedEntries.map((entry) => (
                  <tr
                    key={entry.id}
                    className={`log-row${selectedId === entry.id ? ' selected' : ''}`}
                    onClick={() => selectEntry(entry.id)}
                  >
                    <td>
                      <span className={`badge badge-${entry.https ? 'https' : 'http'}`}>{entry.method}</span>
                    </td>
                    <td className="domain-cell">{entry.hostname}</td>
                    <td className="log-path-cell">
                      {/* The row's onClick handles mouse clicks; this button makes each
                          request reachable by Tab. Enter/Space fire a click that bubbles
                          to the row, so it needs no handler of its own. */}
                      <button
                        type="button"
                        className="log-row-button"
                        ref={(el) => {
                          if (el) rowButtonsRef.current.set(entry.id, el);
                          else rowButtonsRef.current.delete(entry.id);
                        }}
                        aria-label={`${entry.method} ${entry.hostname}${entry.path}`}
                        aria-pressed={selectedId === entry.id}
                      >
                        {entry.path}
                      </button>
                    </td>
                    <td>
                      <span className={`badge ${statusBadgeClass(entry.status)}`} title={entry.error || undefined}>
                        {entry.status ?? '—'}
                      </span>
                      {entry.mocked && (
                        <span className="badge badge-mock">{t('log.table.mock')}</span>
                      )}
                    </td>
                    <td className="text-end log-latency-cell">
                      {entry.latencyMs != null ? `${entry.latencyMs} ms` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selectedEntry && (
            <LogDetailPanel
              entry={selectedEntry}
              settings={settings}
              detailTab={detailTab}
              setDetailTab={setDetailTab}
              onClose={closeDetails}
              onConvertToMock={onConvertToMock}
            />
          )}
        </div>
      )}
    </div>
  );
});
