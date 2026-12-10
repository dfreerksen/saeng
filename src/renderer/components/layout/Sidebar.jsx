import { memo } from 'react';
import { useI18nT } from '../../js/i18nContext.js';

export default memo(function Sidebar({ currentView, setCurrentView, dashboardEnabled, loggingEnabled, onAbout }) {
  const t = useI18nT();
  return (
    <nav className="sidebar">
      {/* aria-current tells screen readers which view is showing (the active class only shows it visually). */}
      {dashboardEnabled && (
        <button
          className={`nav-item${currentView === 'dashboard' ? ' active' : ''}`}
          aria-current={currentView === 'dashboard' ? 'page' : undefined}
          onClick={() => setCurrentView('dashboard')}
        >
          <i className="bi bi-speedometer2" aria-hidden="true" />
          <span>{t('nav.dashboard')}</span>
        </button>
      )}
      <button
        className={`nav-item${currentView === 'mappings' ? ' active' : ''}`}
        aria-current={currentView === 'mappings' ? 'page' : undefined}
        onClick={() => setCurrentView('mappings')}
      >
        <i className="bi bi-arrow-left-right" aria-hidden="true" />
        <span>{t('nav.mappings')}</span>
      </button>
      <button
        className={`nav-item${currentView === 'mocks' ? ' active' : ''}`}
        aria-current={currentView === 'mocks' ? 'page' : undefined}
        onClick={() => setCurrentView('mocks')}
      >
        <i className="bi bi-magic" aria-hidden="true" />
        <span>{t('nav.mocks')}</span>
      </button>
      {loggingEnabled && (
        <button
          className={`nav-item${currentView === 'log' ? ' active' : ''}`}
          aria-current={currentView === 'log' ? 'page' : undefined}
          onClick={() => setCurrentView('log')}
        >
          <i className="bi bi-list-columns-reverse" aria-hidden="true" />
          <span>{t('nav.log')}</span>
        </button>
      )}
      <button
        className={`nav-item${currentView === 'settings' ? ' active' : ''}`}
        aria-current={currentView === 'settings' ? 'page' : undefined}
        onClick={() => setCurrentView('settings')}
      >
        <i className="bi bi-gear-wide-connected" aria-hidden="true" />
        <span>{t('nav.settings')}</span>
      </button>
      <button
        className={`nav-item${currentView === 'help' ? ' active' : ''}`}
        aria-current={currentView === 'help' ? 'page' : undefined}
        onClick={() => setCurrentView('help')}
      >
        <i className="bi bi-question-circle" aria-hidden="true" />
        <span>{t('nav.help')}</span>
      </button>
      <button className="nav-item" onClick={onAbout}>
        <i className="bi bi-info-circle" aria-hidden="true" />
        <span>{t('nav.about')}</span>
      </button>
    </nav>
  );
});
