import Modal, { ModalBody, ModalFooter } from './Modal.jsx';
import Button from '../utilities/Button.jsx';

export default function ConfirmModal({ title, message, confirmLabel, cancelLabel, confirmVariant = 'danger', onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <ModalBody>
        <p className="mb-0">{message}</p>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" className="btn-cancel" onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button variant={confirmVariant} className="btn-confirm" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
