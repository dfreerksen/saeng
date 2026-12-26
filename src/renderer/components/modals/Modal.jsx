import { useEffect, useId, useRef, useState } from 'react';
import { useI18nT } from '../../js/i18nContext.js';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// The element that names the dialog: the modal's heading, or an element a
// modal without one marks with data-modal-title (e.g. the About modal).
const TITLE = '.modal-title, [data-modal-title]';

function focusableIn(container) {
  return [...container.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden], [inert]'));
}

function classNames(...classes) {
  return classes.filter(Boolean).join(' ');
}

// The parts of a dialog's content. They're here, with the frame, so Bootstrap's
// modal class names live in one file: Bootstrap 6 renames them all (modal-body
// becomes dialog-body, and so on). A footer goes after the body, or inside its
// form when it holds the submit button.
export function ModalBody({ className, children }) {
  return <div className={classNames('modal-body', className)}>{children}</div>;
}

export function ModalFooter({ children }) {
  return <div className="modal-footer">{children}</div>;
}

// `title` adds a header with the title, any `headerActions` and a close button.
// A dialog without one marks its own heading with data-modal-title instead.
// `size` is a Bootstrap size (lg), `scrollable` keeps a long body inside the
// window, and `className` goes on the dialog box.
export default function Modal({ title, headerActions, size, scrollable = false, className, onClose, children }) {
  const t = useI18nT();
  const mouseDownOnBackdropRef = useRef(false);
  const dialogRef = useRef(null);
  const fallbackTitleId = useId();
  // Captured during the first render, before any child effect (e.g. a form
  // focusing its first field) moves focus into the dialog.
  const [opener] = useState(() => document.activeElement);

  useEffect(() => {
    document.body.classList.add('modal-open');
    return () => document.body.classList.remove('modal-open');
  }, []);

  // Name the dialog after its heading, move focus into it, and give focus
  // back to whatever opened it when it closes.
  useEffect(() => {
    const dialog = dialogRef.current;
    const title = dialog.querySelector(TITLE);
    if (title) {
      if (!title.id) title.id = fallbackTitleId;
      dialog.setAttribute('aria-labelledby', title.id);
    }
    // A modal that focused one of its own fields keeps that; otherwise focus
    // the dialog itself so screen readers announce it by name.
    if (!dialog.contains(document.activeElement)) dialog.focus();

    return () => {
      if (opener && opener !== document.body && opener.isConnected) opener.focus();
    };
  }, [fallbackTitleId, opener]);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      // Keep Tab and Shift+Tab inside the dialog while it is open.
      const dialog = dialogRef.current;
      const items = focusableIn(dialog);
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const closeButton = <button type="button" className="btn-close" onClick={onClose} aria-label={t('common.close')} />;

  return (
    <>
      <div
        ref={dialogRef}
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onMouseDown={(e) => { mouseDownOnBackdropRef.current = e.target === e.currentTarget; }}
        onClick={(e) => {
          if (mouseDownOnBackdropRef.current && e.target === e.currentTarget) onClose();
          mouseDownOnBackdropRef.current = false;
        }}
      >
        <div
          className={classNames(
            'modal-dialog',
            size && `modal-${size}`,
            'modal-dialog-centered',
            scrollable && 'modal-dialog-scrollable',
            className,
          )}
        >
          <div className="modal-content">
            {title && (
              <div className="modal-header">
                <h1 className="modal-title fs-5">{title}</h1>
                {headerActions ? (
                  <div className="modal-header-actions">
                    {headerActions}
                    {closeButton}
                  </div>
                ) : closeButton}
              </div>
            )}
            {children}
          </div>
        </div>
      </div>
      <div className="modal-backdrop fade show" />
    </>
  );
}
