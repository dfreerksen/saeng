import { useId } from 'react';
import { getOS } from '../../js/os.js';
import { useI18nT } from '../../js/i18nContext.js';

export default function PreferencesSection({ settings, locales, onSettingsChange, onLocaleChange, onColorModeChange, showToast }) {
  const t = useI18nT();
  // Ties each control to its visible name and description for screen readers.
  const id = useId();
  const os = getOS();

  return (
    <div className="settings-section">
      <div className="settings-section-title" role="heading" aria-level="2">{t('settings.preferences.title')}</div>

      <div className="setting-row">
        <div className="setting-info">
          <div className="setting-name" id={`${id}-colorMode`}>{t('settings.preferences.colorMode.label')}</div>
          <div className="setting-desc" id={`${id}-colorMode-desc`}>{t('settings.preferences.colorMode.description')}</div>
        </div>
        <select
          aria-labelledby={`${id}-colorMode`}
          aria-describedby={`${id}-colorMode-desc`}
          className="color-mode-select"
          value={settings.colorMode || 'auto'}
          onChange={(e) => onColorModeChange(e.target.value)}
        >
          <option value="auto">{t('settings.preferences.colorMode.options.auto')}</option>
          <option value="light">{t('settings.preferences.colorMode.options.light')}</option>
          <option value="dark">{t('settings.preferences.colorMode.options.dark')}</option>
        </select>
      </div>

      <div className="setting-row">
        <div className="setting-info">
          <div className="setting-name" id={`${id}-language`}>{t('settings.preferences.language.label')}</div>
          <div className="setting-desc" id={`${id}-language-desc`}>{t('settings.preferences.language.description')}</div>
        </div>
        <select
          aria-labelledby={`${id}-language`}
          aria-describedby={`${id}-language-desc`}
          className="locale-select"
          value={settings.locale || 'en'}
          onChange={(e) => onLocaleChange(e.target.value)}
        >
          {locales.map((l) => (
            <option key={l.code} value={l.code} lang={l.code} dir={l.dir}>{l.name}</option>
          ))}
        </select>
      </div>

      <div className="setting-row">
        <div className="setting-info">
          <div className="setting-name" id={`${id}-dashboard`}>{t('settings.preferences.dashboard.label')}</div>
          <div className="setting-desc" id={`${id}-dashboard-desc`}>{t('settings.preferences.dashboard.description')}</div>
        </div>
        <label className="toggle">
          <input
            aria-labelledby={`${id}-dashboard`}
            aria-describedby={`${id}-dashboard-desc`}
            type="checkbox"
            checked={!!settings.dashboardEnabled}
            onChange={async (e) => {
              const checked = e.target.checked;
              await onSettingsChange({ dashboardEnabled: checked });
              showToast(checked ? t('flash.dashboard.enabled') : t('flash.dashboard.disabled'), 'info');
            }}
          />
          <span className="toggle-track" />
        </label>
      </div>

      <div className="setting-row">
        <div className="setting-info">
          <div className="setting-name" id={`${id}-iconMode`}>{t('settings.preferences.iconMode.label')}</div>
          <div className="setting-desc" id={`${id}-iconMode-desc`}>{t('settings.preferences.iconMode.description')}</div>
        </div>
        <select
          aria-labelledby={`${id}-iconMode`}
          aria-describedby={`${id}-iconMode-desc`}
          className="icon-mode-select"
          value={settings.iconMode || 'both'}
          onChange={async (e) => {
            await onSettingsChange({ iconMode: e.target.value });
            showToast(t('flash.settings.updated'), 'info');
          }}
        >
          <option value="both">{t(`settings.preferences.iconMode.options.both.${os}`)}</option>
          <option value="tray">{t(`settings.preferences.iconMode.options.tray.${os}`)}</option>
          <option value="dock">{t(`settings.preferences.iconMode.options.dock.${os}`)}</option>
        </select>
      </div>
    </div>
  );
}
