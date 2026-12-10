import { memo } from 'react';
import Tooltip from '../utilities/Tooltip.jsx';
import { useI18nT } from '../../js/i18nContext.js';

// One sidebar button. When the sidebar is collapsed the label is hidden
// visually but stays in the button, so it's still the button's accessible
// name, and it's shown as a tooltip beside the icon instead.
function SidebarButton({ icon, label, collapsed, active, onClick, className = 'nav-item' }) {
  return (
    <Tooltip title={collapsed ? label : null} placement="right">
      <button
        type="button"
        className={`${className}${active ? ' active' : ''}`}
        // aria-current tells screen readers which view is showing (the active
        // class only shows it visually).
        aria-current={active ? 'page' : undefined}
        onClick={onClick}
      >
        <i className={`bi ${icon}`} aria-hidden="true" />
        <span className="nav-label">{label}</span>
      </button>
    </Tooltip>
  );
}

export default memo(function Sidebar({
  currentView,
  setCurrentView,
  dashboardEnabled,
  loggingEnabled,
  onAbout,
  collapsed = false,
  forceCollapsed = false,
  onToggleCollapsed,
}) {
  const t = useI18nT();
  // At 150% zoom and above the sidebar is always icons-only, and the toggle is
  // hidden; the user's own collapsed/expanded choice is kept for when the
  // zoom comes back down.
  const isCollapsed = forceCollapsed || collapsed;

  const views = [
    dashboardEnabled && { view: 'dashboard', icon: 'bi-speedometer2' },
    { view: 'mappings', icon: 'bi-arrow-left-right' },
    { view: 'mocks', icon: 'bi-magic' },
    loggingEnabled && { view: 'log', icon: 'bi-list-columns-reverse' },
    { view: 'settings', icon: 'bi-gear-wide-connected' },
    { view: 'help', icon: 'bi-question-circle' },
  ].filter(Boolean);

  return (
    <div className={`sidebar${isCollapsed ? ' collapsed' : ''}`}>
      <nav className="sidebar-nav">
        {views.map(({ view, icon }) => (
          <SidebarButton
            key={view}
            icon={icon}
            label={t(`nav.${view}`)}
            collapsed={isCollapsed}
            active={currentView === view}
            onClick={() => setCurrentView(view)}
          />
        ))}
        <SidebarButton icon="bi-info-circle" label={t('nav.about')} collapsed={isCollapsed} onClick={onAbout} />
      </nav>
      {!forceCollapsed && onToggleCollapsed && (
        // The label says what pressing it does, so no aria-expanded: the icons
        // stay visible either way, so nothing is actually hidden or shown.
        <SidebarButton
          className="nav-item sidebar-toggle"
          icon={collapsed ? 'bi-chevron-double-right' : 'bi-chevron-double-left'}
          label={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          collapsed={isCollapsed}
          onClick={onToggleCollapsed}
        />
      )}
    </div>
  );
});
