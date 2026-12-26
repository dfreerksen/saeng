import Modal from './Modal.jsx';
import Button from '../utilities/Button.jsx';
import { useI18nT } from '../../js/i18nContext.js';

export default function ConfirmModal({ title, message, confirmLabel, cancelLabel, confirmVariant = 'danger', onConfirm, onClose }) {
  const t = useI18nT();
  return (
    <Modal onClose={onClose}>
      <div className="modal-dialog modal-dialog-centered">
        <div className="modal-content">
          <div className="modal-header">
            <h1 className="modal-title fs-5">{title}</h1>
            <button type="button" className="btn-close" onClick={onClose} aria-label={t('common.close')} />
          </div>
          <div className="modal-body">
            <p className="mb-0">{message}</p>
          </div>
          <div className="modal-footer">
            <Button variant="secondary" className="btn-cancel" onClick={onClose}>
              {cancelLabel}
            </Button>
            <Button variant={confirmVariant} className="btn-confirm" onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
