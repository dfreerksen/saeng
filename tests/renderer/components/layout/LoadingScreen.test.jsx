// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LoadingScreen from '../../../../src/renderer/components/layout/LoadingScreen.jsx';
import { I18nContext } from '../../../../src/renderer/js/i18nContext.js';

// jsdom has no animations API, so each test says which transitions are running.
function runningTransitions(...properties) {
  Element.prototype.getAnimations = () => properties.map((transitionProperty) => ({ transitionProperty }));
}

beforeEach(() => runningTransitions('opacity'));
afterEach(() => { delete Element.prototype.getAnimations; });

describe('LoadingScreen', () => {
  it('renders a spinner with a translated accessible label', () => {
    const t = vi.fn((key) => `[${key}]`);
    render(
      <I18nContext value={t}>
        <LoadingScreen />
      </I18nContext>
    );
    expect(screen.getByRole('status')).toHaveTextContent('[common.loading]');
  });

  it('adds the exit class only while fading out', () => {
    const { container, rerender } = render(<LoadingScreen fadingOut={false} />);
    const el = container.querySelector('.app-loading');
    expect(el).not.toHaveClass('app-loading-exit');
    rerender(<LoadingScreen fadingOut />);
    expect(el).toHaveClass('app-loading-exit');
  });

  it('calls onExited when its own opacity transition ends', () => {
    const onExited = vi.fn();
    const { container } = render(<LoadingScreen fadingOut onExited={onExited} />);
    const el = container.querySelector('.app-loading');
    fireEvent.transitionEnd(el, { propertyName: 'transform' });
    expect(onExited).not.toHaveBeenCalled();
    fireEvent.transitionEnd(el, { propertyName: 'opacity' });
    expect(onExited).toHaveBeenCalledTimes(1);
  });

  it('ignores opacity transitions bubbling up from children', () => {
    const onExited = vi.fn();
    const { container } = render(<LoadingScreen fadingOut onExited={onExited} />);
    fireEvent.transitionEnd(container.querySelector('.app-loading-logo'), { propertyName: 'opacity' });
    expect(onExited).not.toHaveBeenCalled();
  });

  it('waits for the fade when one is running', () => {
    const onExited = vi.fn();
    const { rerender } = render(<LoadingScreen fadingOut={false} onExited={onExited} />);
    rerender(<LoadingScreen fadingOut onExited={onExited} />);
    expect(onExited).not.toHaveBeenCalled();
  });

  it('calls onExited straight away when no fade starts', () => {
    // Happens when it is told to fade out before it was ever drawn: with no
    // transition there is no transitionend to wait for.
    runningTransitions();
    const onExited = vi.fn();
    const { rerender } = render(<LoadingScreen fadingOut={false} onExited={onExited} />);
    expect(onExited).not.toHaveBeenCalled();
    rerender(<LoadingScreen fadingOut onExited={onExited} />);
    expect(onExited).toHaveBeenCalledTimes(1);
  });

  it('does not mistake another transition for the fade', () => {
    runningTransitions('transform');
    const onExited = vi.fn();
    render(<LoadingScreen fadingOut onExited={onExited} />);
    expect(onExited).toHaveBeenCalledTimes(1);
  });
});
