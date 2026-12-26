// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Toast from '../../../../src/renderer/components/utilities/Toast.jsx';

describe('Toast', () => {
  it('renders an empty live region when toasts array is empty', () => {
    // Kept in the DOM so screen readers announce toasts added to it later.
    const { container } = render(<Toast toasts={[]} />);
    const region = container.querySelector('#toast');
    expect(region).toBeInTheDocument();
    expect(region).toBeEmptyDOMElement();
  });

  it('is a polite live region so screen readers announce new toasts', () => {
    render(<Toast toasts={[]} />);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
  });

  it('keeps the same live region element when toasts arrive', () => {
    const { rerender } = render(<Toast toasts={[]} />);
    const region = screen.getByRole('status');
    rerender(<Toast toasts={[{ id: 1, message: 'Saved', type: 'success' }]} />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent('Saved');
  });

  it('hides the decorative icon from screen readers', () => {
    const { container } = render(<Toast toasts={[{ id: 1, message: 'OK', type: 'success' }]} />);
    expect(container.querySelector('.bi-check-circle')).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders a toast message', () => {
    render(<Toast toasts={[{ id: 1, message: 'Hello world', type: 'info' }]} />);
    expect(screen.getByText('Hello world')).toBeInTheDocument();
  });

  it('renders multiple toasts', () => {
    const toasts = [
      { id: 1, message: 'First', type: 'info' },
      { id: 2, message: 'Second', type: 'success' },
      { id: 3, message: 'Third', type: 'error' },
    ];
    render(<Toast toasts={toasts} />);
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
    expect(screen.getByText('Third')).toBeInTheDocument();
  });

  it('applies alert-success class for success type', () => {
    const { container } = render(<Toast toasts={[{ id: 1, message: 'OK', type: 'success' }]} />);
    expect(container.querySelector('.alert-success')).toBeInTheDocument();
  });

  it("applies Bootstrap's alert-danger class for error type", () => {
    // Bootstrap has no alert-error, so that class would leave errors uncolored.
    const { container } = render(<Toast toasts={[{ id: 1, message: 'Err', type: 'error' }]} />);
    expect(container.querySelector('.alert-danger')).toBeInTheDocument();
    expect(container.querySelector('.alert-error')).not.toBeInTheDocument();
  });

  it('applies alert-info class for info type', () => {
    const { container } = render(<Toast toasts={[{ id: 1, message: 'Info', type: 'info' }]} />);
    expect(container.querySelector('.alert-info')).toBeInTheDocument();
  });

  it('uses check-circle icon for success type', () => {
    const { container } = render(<Toast toasts={[{ id: 1, message: 'OK', type: 'success' }]} />);
    expect(container.querySelector('.bi-check-circle')).toBeInTheDocument();
  });

  it('uses x-circle icon for error type', () => {
    const { container } = render(<Toast toasts={[{ id: 1, message: 'Err', type: 'error' }]} />);
    expect(container.querySelector('.bi-x-circle')).toBeInTheDocument();
  });

  it('uses info-circle icon for info type', () => {
    const { container } = render(<Toast toasts={[{ id: 1, message: 'Info', type: 'info' }]} />);
    expect(container.querySelector('.bi-info-circle')).toBeInTheDocument();
  });

  it('falls back to info-circle icon for an unknown type', () => {
    const { container } = render(<Toast toasts={[{ id: 1, message: 'Hmm', type: 'warning' }]} />);
    expect(container.querySelector('.bi-info-circle')).toBeInTheDocument();
  });

  it('renders inside a #toast container', () => {
    const { container } = render(<Toast toasts={[{ id: 1, message: 'Hi', type: 'info' }]} />);
    expect(container.querySelector('#toast')).toBeInTheDocument();
  });
});

describe('Toast — dismissing', () => {
  it('gives each toast a close button that dismisses it', () => {
    const onDismiss = vi.fn();
    render(<Toast toasts={[{ id: 7, message: 'Import failed', type: 'error' }]} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    expect(onDismiss).toHaveBeenCalledWith(7);
  });

  it('shows no close button when there is nothing to dismiss with', () => {
    render(<Toast toasts={[{ id: 1, message: 'Hi', type: 'info' }]} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
