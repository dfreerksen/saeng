// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('bootstrap', () => ({
  Tooltip: vi.fn(function BsTooltipMock() {
    this.hide = vi.fn();
    this.dispose = vi.fn();
  }),
}));

import { Tooltip as BsTooltip } from 'bootstrap';
import Tooltip from '../../../../src/renderer/components/utilities/Tooltip.jsx';

describe('Tooltip', () => {
  beforeEach(() => {
    vi.mocked(BsTooltip).mockClear();
  });

  it('renders the child element', () => {
    render(<Tooltip title="Hint"><button>Click me</button></Tooltip>);
    expect(screen.getByText('Click me')).toBeInTheDocument();
  });

  it('creates a Bootstrap Tooltip on mount when title is provided', () => {
    render(<Tooltip title="My hint"><button>Hover</button></Tooltip>);
    expect(BsTooltip).toHaveBeenCalledOnce();
    expect(BsTooltip).toHaveBeenCalledWith(
      expect.any(Element),
      expect.objectContaining({ title: 'My hint', trigger: 'hover focus' })
    );
  });

  it('does not create a Bootstrap Tooltip when title is empty', () => {
    render(<Tooltip title=""><button>No tip</button></Tooltip>);
    expect(BsTooltip).not.toHaveBeenCalled();
  });

  it('does not create a Bootstrap Tooltip when title is falsy', () => {
    render(<Tooltip title={null}><button>No tip</button></Tooltip>);
    expect(BsTooltip).not.toHaveBeenCalled();
  });

  it('blurs the child when clicked with a pointer, instead of forcing the tooltip closed', () => {
    render(<Tooltip title="Hint"><button>Click</button></Tooltip>);
    const instance = vi.mocked(BsTooltip).mock.instances[0];
    const button = screen.getByText('Click');
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button, { detail: 1 });
    expect(document.activeElement).not.toBe(button);
    expect(instance.hide).not.toHaveBeenCalled();
  });

  it('keeps focus on the child when it is activated from the keyboard', () => {
    // Enter/Space fire a click with detail 0; blurring then would lose the
    // keyboard user's place (and the focus a modal hands back on close).
    render(<Tooltip title="Hint"><button>Click</button></Tooltip>);
    const button = screen.getByText('Click');
    button.focus();
    fireEvent.click(button, { detail: 0 });
    expect(document.activeElement).toBe(button);
  });

  it('disposes the tooltip on unmount without calling hide() first', () => {
    // dispose() alone tears down the tip element/listeners regardless of
    // shown state. Calling hide() first would queue a post-transition
    // callback that later runs against an already-disposed (nulled-out)
    // instance and throws - see the About-modal rapid-toggle crash.
    const { unmount } = render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
    const instance = vi.mocked(BsTooltip).mock.instances[0];
    unmount();
    expect(instance.hide).not.toHaveBeenCalled();
    expect(instance.dispose).toHaveBeenCalled();
  });

  describe('accessible name', () => {
    it('names an icon-only button after its tooltip', () => {
      render(<Tooltip title="Edit"><button><i className="bi bi-pencil" /></button></Tooltip>);
      expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    });

    it('names a focusable role="img" icon after its tooltip', () => {
      render(<Tooltip title="Mocking on"><i role="img" tabIndex={0} /></Tooltip>);
      expect(screen.getByRole('img', { name: 'Mocking on' })).toBeInTheDocument();
    });

    it('keeps an aria-label the caller set', () => {
      render(<Tooltip title="Tooltip text"><button aria-label="Own label" /></Tooltip>);
      expect(screen.getByRole('button')).toHaveAttribute('aria-label', 'Own label');
    });

    it('does not label an element that has its own text', () => {
      render(<Tooltip title="Hint"><button>Visible text</button></Tooltip>);
      expect(screen.getByRole('button')).not.toHaveAttribute('aria-label');
    });

    it('does not label a non-interactive wrapper such as a <label>', () => {
      const { container } = render(
        <Tooltip title="Hint"><label><input type="checkbox" aria-label="Own" /></label></Tooltip>
      );
      expect(container.querySelector('label')).not.toHaveAttribute('aria-label');
    });

    it('updates the label when the title changes and removes it on unmount', () => {
      const { rerender, unmount } = render(<Tooltip title="One"><button /></Tooltip>);
      const button = screen.getByRole('button');
      expect(button).toHaveAttribute('aria-label', 'One');
      rerender(<Tooltip title="Two"><button /></Tooltip>);
      expect(button).toHaveAttribute('aria-label', 'Two');
      unmount();
      expect(button).not.toHaveAttribute('aria-label');
    });
  });

  describe('Escape', () => {
    it('hides a visible tooltip and stops the key reaching other handlers', () => {
      const outer = vi.fn();
      document.addEventListener('keydown', outer);
      try {
        render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
        const instance = vi.mocked(BsTooltip).mock.instances[0];
        const button = screen.getByText('Btn');
        fireEvent(button, new Event('show.bs.tooltip'));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(instance.hide).toHaveBeenCalledOnce();
        expect(outer).not.toHaveBeenCalled();
      } finally {
        document.removeEventListener('keydown', outer);
      }
    });

    it('lets the next Escape through once the tooltip is dismissed', () => {
      const outer = vi.fn();
      document.addEventListener('keydown', outer);
      try {
        render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
        const instance = vi.mocked(BsTooltip).mock.instances[0];
        fireEvent(screen.getByText('Btn'), new Event('show.bs.tooltip'));
        fireEvent.keyDown(document, { key: 'Escape' });
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(instance.hide).toHaveBeenCalledOnce();
        expect(outer).toHaveBeenCalledOnce();
      } finally {
        document.removeEventListener('keydown', outer);
      }
    });

    it('ignores Escape when the tooltip is not showing', () => {
      const outer = vi.fn();
      document.addEventListener('keydown', outer);
      try {
        render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
        const instance = vi.mocked(BsTooltip).mock.instances[0];
        const button = screen.getByText('Btn');
        fireEvent(button, new Event('show.bs.tooltip'));
        fireEvent(button, new Event('hidden.bs.tooltip'));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(instance.hide).not.toHaveBeenCalled();
        expect(outer).toHaveBeenCalledOnce();
      } finally {
        document.removeEventListener('keydown', outer);
      }
    });

    it('ignores other keys while the tooltip is showing', () => {
      render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
      const instance = vi.mocked(BsTooltip).mock.instances[0];
      fireEvent(screen.getByText('Btn'), new Event('show.bs.tooltip'));
      fireEvent.keyDown(document, { key: 'Enter' });
      expect(instance.hide).not.toHaveBeenCalled();
    });

    it('stops listening when unmounted while showing', () => {
      const outer = vi.fn();
      document.addEventListener('keydown', outer);
      try {
        const { unmount } = render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
        fireEvent(screen.getByText('Btn'), new Event('show.bs.tooltip'));
        unmount();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(outer).toHaveBeenCalledOnce();
      } finally {
        document.removeEventListener('keydown', outer);
      }
    });
  });
});

describe('Tooltip — hoverable', () => {
  // Stands in for the tooltip element Bootstrap inserts, wired up the way
  // Bootstrap does it: aria-describedby on the trigger, then 'inserted'.
  function showTooltipElement(trigger) {
    const tipEl = document.createElement('div');
    tipEl.id = 'tooltip-test';
    document.body.appendChild(tipEl);
    trigger.setAttribute('aria-describedby', tipEl.id);
    fireEvent(trigger, new Event('show.bs.tooltip'));
    fireEvent(trigger, new Event('inserted.bs.tooltip'));
    return tipEl;
  }

  function bootstrapHide(trigger) {
    const event = new Event('hide.bs.tooltip', { cancelable: true });
    trigger.dispatchEvent(event);
    return event.defaultPrevented;
  }

  beforeEach(() => {
    vi.mocked(BsTooltip).mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.getElementById('tooltip-test')?.remove();
  });

  it('gives Bootstrap a short hide delay, time to move onto the tooltip', () => {
    render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
    expect(BsTooltip).toHaveBeenCalledWith(
      expect.any(Element),
      expect.objectContaining({ delay: { show: 0, hide: 100 } })
    );
  });

  it("cancels Bootstrap's hide while the pointer is over the tooltip", () => {
    render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
    const button = screen.getByText('Btn');
    const tipEl = showTooltipElement(button);
    expect(bootstrapHide(button)).toBe(false);
    fireEvent.mouseEnter(tipEl);
    expect(bootstrapHide(button)).toBe(true);
  });

  it('closes once the pointer leaves the tooltip', () => {
    render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
    const instance = vi.mocked(BsTooltip).mock.instances[0];
    const tipEl = showTooltipElement(screen.getByText('Btn'));
    fireEvent.mouseEnter(tipEl);
    fireEvent.mouseLeave(tipEl);
    vi.advanceTimersByTime(99);
    expect(instance.hide).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(instance.hide).toHaveBeenCalledOnce();
  });

  it('stays open when the pointer goes from the tooltip back to its element', () => {
    render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
    const instance = vi.mocked(BsTooltip).mock.instances[0];
    const button = screen.getByText('Btn');
    const tipEl = showTooltipElement(button);
    fireEvent.mouseEnter(tipEl);
    fireEvent.mouseLeave(tipEl);
    vi.advanceTimersByTime(50);
    fireEvent.mouseEnter(button);
    vi.advanceTimersByTime(500);
    expect(instance.hide).not.toHaveBeenCalled();
  });

  it('stays open while its element has keyboard focus', () => {
    render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
    const instance = vi.mocked(BsTooltip).mock.instances[0];
    const button = screen.getByText('Btn');
    button.focus();
    const tipEl = showTooltipElement(button);
    fireEvent.mouseEnter(tipEl);
    fireEvent.mouseLeave(tipEl);
    vi.advanceTimersByTime(500);
    expect(instance.hide).not.toHaveBeenCalled();
  });

  it('still closes on Escape with the pointer resting on the tooltip', () => {
    let hidePrevented = null;
    vi.mocked(BsTooltip).mockImplementationOnce(function BsTooltipMock(el) {
      this.dispose = vi.fn();
      this.hide = vi.fn(() => { hidePrevented = bootstrapHide(el); });
    });
    render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
    const tipEl = showTooltipElement(screen.getByText('Btn'));
    fireEvent.mouseEnter(tipEl);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(hidePrevented).toBe(false);
  });

  it('stops its timer when unmounted', () => {
    const { unmount } = render(<Tooltip title="Hint"><button>Btn</button></Tooltip>);
    const instance = vi.mocked(BsTooltip).mock.instances[0];
    const tipEl = showTooltipElement(screen.getByText('Btn'));
    fireEvent.mouseEnter(tipEl);
    fireEvent.mouseLeave(tipEl);
    unmount();
    vi.advanceTimersByTime(500);
    expect(instance.hide).not.toHaveBeenCalled();
  });
});

