import { memo } from 'react';
import { useI18nT } from '../../js/i18nContext.js';

export default memo(function Titlebar({ proxyRunning, updateInfo, onProxyToggle }) {
  const t = useI18nT();
  return (
    <header className="titlebar">
      <span className="titlebar-title">{t('application.name')}</span>
      <div className="titlebar-spacer" />
      {updateInfo?.updateAvailable && (
        <button
          type="button"
          className="update-badge"
          onClick={() => window.electronAPI.app.openExternal(updateInfo.url)}
          title={t('update.tooltip', { version: updateInfo.latestVersion })}
        >
          <i className="bi bi-arrow-up-circle" aria-hidden="true" />
          <span>{t('update.available')}</span>
        </button>
      )}
      <button
        type="button"
        className={`status-pill${proxyRunning ? ' running' : ''}`}
        onClick={onProxyToggle}
        title={proxyRunning ? t('proxy.action.stop') : t('proxy.action.start')}
      >
        <span className={`status-dot ${proxyRunning ? 'running' : 'stopped'}`} aria-hidden="true" />
        <span>{proxyRunning ? t('proxy.status.running') : t('proxy.status.stopped')}</span>
        {/* The visible text is the state; screen readers also hear what pressing it does.
            The explicit space keeps the two from being read as one run-on word. */}
        {' '}
        <span className="visually-hidden">{proxyRunning ? t('proxy.action.stop') : t('proxy.action.start')}</span>
      </button>
    </header>
  );
});
