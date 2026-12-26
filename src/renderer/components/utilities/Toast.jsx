import { useI18nT } from '../../js/i18nContext.js';

const ICONS = { success: 'check-circle', error: 'x-circle', info: 'info-circle' };

// Toast types whose Bootstrap alert class has a different name.
const ALERT_VARIANTS = { error: 'danger' };

export default function Toast({ toasts, onDismiss }) {
  const t = useI18nT();
  // The container is always rendered, even when empty: screen readers only
  // announce content added to a live region that already exists, so a region
  // that appears together with its first toast would never be read out.
  return (
    <div id="toast" role="status" aria-live="polite">
      {toasts.map(({ id, message, type }) => (
        <div key={id} className={`alert alert-${ALERT_VARIANTS[type] ?? type} d-flex align-items-center`}>
          <i className={`bi bi-${ICONS[type] ?? 'info-circle'} me-2`} aria-hidden="true" />
          <div>{message}</div>
          {onDismiss && (
            <button
              type="button"
              className="btn-close ms-3"
              aria-label={t('common.close')}
              onClick={() => onDismiss(id)}
            />
          )}
        </div>
      ))}
    </div>
  );
}
