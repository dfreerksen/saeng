// @vitest-environment jsdom
import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Button from '../../../../src/renderer/components/utilities/Button.jsx';

const button = () => screen.getByRole('button');

describe('Button — classes', () => {
  it('renders a solid variant', () => {
    render(<Button variant="primary">Save</Button>);
    expect(button()).toHaveClass('btn btn-primary', { exact: true });
  });

  it('renders an outline variant', () => {
    render(<Button variant="danger" outline>Delete</Button>);
    expect(button()).toHaveClass('btn btn-outline-danger', { exact: true });
  });

  it('adds the size class', () => {
    render(<Button variant="secondary" outline size="sm">Back</Button>);
    expect(button()).toHaveClass('btn btn-outline-secondary btn-sm', { exact: true });
  });

  it('adds the active class only while active', () => {
    const { rerender } = render(<Button variant="secondary" active>Pause</Button>);
    expect(button()).toHaveClass('active');
    rerender(<Button variant="secondary" active={false}>Pause</Button>);
    expect(button()).not.toHaveClass('active');
  });

  it('keeps extra classes alongside its own', () => {
    render(<Button variant="primary" outline className="btn-edit">Edit</Button>);
    expect(button()).toHaveClass('btn btn-outline-primary btn-edit', { exact: true });
  });

  it('is a plain btn without a variant', () => {
    render(<Button className="btn-help" aria-label="Help" />);
    expect(button()).toHaveClass('btn btn-help', { exact: true });
  });
});

describe('Button — element', () => {
  it('does not submit a form unless asked to', () => {
    const { rerender } = render(<Button>Add row</Button>);
    expect(button()).toHaveAttribute('type', 'button');
    rerender(<Button type="submit">Save</Button>);
    expect(button()).toHaveAttribute('type', 'submit');
  });

  it('passes other props to the button', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick} aria-label="Copy" aria-pressed />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy', pressed: true }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('can be disabled', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick} disabled>Export</Button>);
    fireEvent.click(button());
    expect(onClick).not.toHaveBeenCalled();
  });

  it('gives its ref the button element, so Tooltip can attach to it', () => {
    const ref = createRef();
    render(<Button ref={ref}>Import</Button>);
    expect(ref.current).toBe(button());
  });
});
