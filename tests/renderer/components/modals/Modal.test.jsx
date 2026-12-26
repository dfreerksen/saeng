// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import Modal, { ModalBody, ModalFooter } from '../../../../src/renderer/components/modals/Modal.jsx';

afterEach(() => {
  document.body.classList.remove('modal-open');
});

describe('Modal', () => {
  it('adds modal-open class to document.body on mount', () => {
    render(<Modal onClose={() => {}}><div>Content</div></Modal>);
    expect(document.body).toHaveClass('modal-open');
  });

  it('removes modal-open class from document.body on unmount', () => {
    const { unmount } = render(<Modal onClose={() => {}}><div>Content</div></Modal>);
    unmount();
    expect(document.body).not.toHaveClass('modal-open');
  });

  it('renders children', () => {
    render(<Modal onClose={() => {}}><div>My modal content</div></Modal>);
    expect(screen.getByText('My modal content')).toBeInTheDocument();
  });

  it('renders the modal overlay with show class', () => {
    const { container } = render(<Modal onClose={() => {}}><div>X</div></Modal>);
    expect(container.querySelector('.modal.fade.show')).toBeInTheDocument();
  });

  it('renders the backdrop', () => {
    const { container } = render(<Modal onClose={() => {}}><div>X</div></Modal>);
    expect(container.querySelector('.modal-backdrop.fade.show')).toBeInTheDocument();
  });

  it('calls onClose when the overlay is pressed and released on itself (not a child)', () => {
    const onClose = vi.fn();
    const { container } = render(<Modal onClose={onClose}><div>Content</div></Modal>);
    const overlay = container.querySelector('.modal.fade.show');
    // Simulate a normal click: mousedown and click both target the overlay background.
    fireEvent.mouseDown(overlay, { target: overlay });
    fireEvent.click(overlay, { target: overlay });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not call onClose when inner content is clicked', () => {
    const onClose = vi.fn();
    render(<Modal onClose={onClose}><div>Inner content</div></Modal>);
    fireEvent.mouseDown(screen.getByText('Inner content'));
    fireEvent.click(screen.getByText('Inner content'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not call onClose when mousedown starts on inner content but is released on the overlay (drag-out selection)', () => {
    const onClose = vi.fn();
    const { container } = render(<Modal onClose={onClose}><div>Inner content</div></Modal>);
    const overlay = container.querySelector('.modal.fade.show');
    fireEvent.mouseDown(screen.getByText('Inner content'));
    fireEvent.click(overlay, { target: overlay });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('calls onClose when the Escape key is pressed', () => {
    const onClose = vi.fn();
    render(<Modal onClose={onClose}><div>Content</div></Modal>);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not call onClose for other keys', () => {
    const onClose = vi.fn();
    render(<Modal onClose={onClose}><div>Content</div></Modal>);
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('removes the keydown listener on unmount', () => {
    const onClose = vi.fn();
    const { unmount } = render(<Modal onClose={onClose}><div>Content</div></Modal>);
    unmount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  describe('frame', () => {
    const dialogBox = () => screen.getByRole('dialog').querySelector('.modal-dialog');

    it('wraps the content in a centered dialog box', () => {
      render(<Modal onClose={() => {}}><p>Content</p></Modal>);
      expect(dialogBox()).toHaveClass('modal-dialog modal-dialog-centered', { exact: true });
      expect(screen.getByText('Content').parentElement).toHaveClass('modal-content');
    });

    it('adds the size, scrollable and custom classes', () => {
      render(<Modal size="lg" scrollable className="mock-modal-expanded" onClose={() => {}}><p>Content</p></Modal>);
      expect(dialogBox()).toHaveClass(
        'modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable mock-modal-expanded',
        { exact: true }
      );
    });

    it('has a header with the title and a close button', () => {
      const onClose = vi.fn();
      render(<Modal title="Edit Mapping" onClose={onClose}><p>Content</p></Modal>);
      expect(screen.getByRole('dialog', { name: 'Edit Mapping' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1, name: 'Edit Mapping' })).toHaveClass('modal-title');
      fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('has no header without a title', () => {
      const { container } = render(<Modal onClose={() => {}}><p>Content</p></Modal>);
      expect(container.querySelector('.modal-header')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'common.close' })).not.toBeInTheDocument();
    });

    it('puts header actions before the close button', () => {
      const { container } = render(
        <Modal title="Add Mock" headerActions={<button>Help</button>} onClose={() => {}}><p>Content</p></Modal>
      );
      const buttons = [...container.querySelectorAll('.modal-header button')];
      expect(buttons).toEqual([screen.getByText('Help'), screen.getByRole('button', { name: 'common.close' })]);
    });

    it('has body and footer parts', () => {
      render(
        <Modal onClose={() => {}}>
          <ModalBody className="mock-modal-body-split">Body</ModalBody>
          <ModalFooter>Footer</ModalFooter>
        </Modal>
      );
      expect(screen.getByText('Body')).toHaveClass('modal-body mock-modal-body-split', { exact: true });
      expect(screen.getByText('Footer')).toHaveClass('modal-footer', { exact: true });
    });
  });

  describe('dialog semantics and focus', () => {
    it('is a modal dialog named after its .modal-title', () => {
      render(
        <Modal onClose={() => {}}>
          <h1 className="modal-title">Edit Mapping</h1>
        </Modal>
      );
      const dialog = screen.getByRole('dialog', { name: 'Edit Mapping' });
      expect(dialog).toHaveAttribute('aria-modal', 'true');
    });

    it('keeps an id the title already has', () => {
      render(
        <Modal onClose={() => {}}>
          <h1 className="modal-title" id="my-title">Title</h1>
        </Modal>
      );
      expect(screen.getByRole('dialog')).toHaveAttribute('aria-labelledby', 'my-title');
    });

    it('can be named by an element marked data-modal-title', () => {
      render(
        <Modal onClose={() => {}}>
          <div data-modal-title>Saeng</div>
        </Modal>
      );
      expect(screen.getByRole('dialog', { name: 'Saeng' })).toBeInTheDocument();
    });

    it('moves focus to the dialog when it opens', () => {
      render(<Modal onClose={() => {}}><button>Inside</button></Modal>);
      expect(document.activeElement).toBe(screen.getByRole('dialog'));
    });

    it('leaves focus on a field the modal content focused itself', () => {
      function FocusesField() {
        return <input aria-label="Field" ref={(el) => el?.focus()} />;
      }
      render(<Modal onClose={() => {}}><FocusesField /></Modal>);
      expect(document.activeElement).toBe(screen.getByLabelText('Field'));
    });

    it('returns focus to the element that opened it on close', () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const { unmount } = render(<Modal onClose={() => {}}><button>Inside</button></Modal>);
      expect(document.activeElement).not.toBe(opener);
      unmount();
      expect(document.activeElement).toBe(opener);
      opener.remove();
    });

    it('wraps Tab from the last control to the first', () => {
      render(
        <Modal onClose={() => {}}>
          <button>First</button>
          <button>Last</button>
        </Modal>
      );
      screen.getByText('Last').focus();
      const event = fireEvent.keyDown(document, { key: 'Tab' });
      expect(event).toBe(false); // default prevented
      expect(document.activeElement).toBe(screen.getByText('First'));
    });

    it('wraps Shift+Tab from the first control to the last', () => {
      render(
        <Modal onClose={() => {}}>
          <button>First</button>
          <button>Last</button>
        </Modal>
      );
      screen.getByText('First').focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(screen.getByText('Last'));
    });

    it('sends Shift+Tab from the dialog itself to the last control', () => {
      render(
        <Modal onClose={() => {}}>
          <button>First</button>
          <button>Last</button>
        </Modal>
      );
      expect(document.activeElement).toBe(screen.getByRole('dialog'));
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(screen.getByText('Last'));
    });

    it('lets Tab move normally between controls in the middle', () => {
      render(
        <Modal onClose={() => {}}>
          <button>First</button>
          <button>Middle</button>
          <button>Last</button>
        </Modal>
      );
      screen.getByText('First').focus();
      const event = fireEvent.keyDown(document, { key: 'Tab' });
      expect(event).toBe(true); // browser handles it
    });

    it('skips disabled controls when wrapping', () => {
      render(
        <Modal onClose={() => {}}>
          <button>First</button>
          <button>Last</button>
          <button disabled>Disabled</button>
        </Modal>
      );
      screen.getByText('Last').focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(screen.getByText('First'));
    });
  });
});
