import { useId, useRef } from 'react';
import { useI18nT } from '../js/i18nContext.js';

let rowKeyCounter = 0;

export default function HeaderListEditor({ headers, onChange, label, hint }) {
  const t = useI18nT();
  const id = useId();
  // Stable per-row keys: row objects are recreated on every edit, so identity
  // can't be used, and index keys break focus when a middle row is removed.
  const rowKeys = useRef([]).current;
  while (rowKeys.length < headers.length) rowKeys.push(`hdr-${++rowKeyCounter}`);
  if (rowKeys.length > headers.length) rowKeys.length = headers.length;

  function updateRow(index, field, value) {
    onChange(headers.map((h, i) => (i === index ? { ...h, [field]: value } : h)));
  }

  function addRow() {
    onChange([...headers, { name: '', value: '' }]);
  }

  function removeRow(index) {
    rowKeys.splice(index, 1);
    onChange(headers.filter((_, i) => i !== index));
  }

  return (
    // A labelled group, so each row's inputs are announced with the list's name
    // (e.g. "Request Headers, group").
    <div className="form-group" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`}>
      <div className="form-label" id={`${id}-label`}>
        <span>{label}</span>
        <span className="form-label-hint">{t('mappings.modals.manage.form.optional')}</span>
      </div>
      {headers.map((header, index) => (
        <div className="header-row" key={rowKeys[index]}>
          <input
            className="form-input flex-1"
            aria-label={t('mappings.modals.manage.form.headers.name.placeholder')}
            placeholder={t('mappings.modals.manage.form.headers.name.placeholder')}
            value={header.name}
            onChange={(e) => updateRow(index, 'name', e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <input
            className="form-input flex-1-5"
            aria-label={t('mappings.modals.manage.form.headers.value.placeholder')}
            placeholder={t('mappings.modals.manage.form.headers.value.placeholder')}
            value={header.value}
            onChange={(e) => updateRow(index, 'value', e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="btn btn-outline-danger"
            aria-label={t('mappings.modals.manage.form.headers.remove')}
            onClick={() => removeRow(index)}
          >
            <i className="bi bi-trash" aria-hidden="true" />
          </button>
        </div>
      ))}
      <button type="button" className="btn btn-outline-secondary btn-sm" onClick={addRow}>
        {t('mappings.modals.manage.form.headers.add')}
      </button>
      <div className="form-hint" id={`${id}-hint`}>{hint}</div>
    </div>
  );
}
