import { useRef, useEffect, cloneElement } from 'react';
import { Tooltip as BsTooltip } from 'bootstrap';

// Elements that can take an accessible name from their tooltip: controls, and
// elements the caller made focusable or gave a role (e.g. role="img" icons).
const NAMEABLE = 'button, a[href], [role], [tabindex]';

export default function Tooltip({ title, placement, children }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !title) return;
    const tip = new BsTooltip(el, { title, trigger: 'hover focus', ...(placement && { placement }) });
    // Bootstrap only copies a tooltip into aria-label when it comes from a
    // title attribute; we pass it as an option, so do the same here. Without
    // this, icon-only buttons have no accessible name and screen readers just
    // say "button". Never overrides an aria-label the caller set, and skips
    // elements with visible text (that text is already their name).
    const autoLabel = !el.hasAttribute('aria-label') && !el.textContent.trim() && el.matches(NAMEABLE);
    if (autoLabel) el.setAttribute('aria-label', title);
    // Clicking a button focuses it, which (via the 'focus' trigger) keeps the
    // tooltip open. Blur instead of tip.hide() here: hide() forces Bootstrap's
    // internal trigger state closed without going through its own focusout
    // handling, so the native focusin from this same click immediately
    // schedules a fresh show() and the tooltip flashes back in. Blurring lets
    // Bootstrap's own _leave()/_isWithActiveTrigger() bookkeeping decide.
    //
    // Only for pointer clicks (detail > 0). A click fired by Enter/Space has
    // detail 0: blurring there would drop a keyboard user's place, and focus
    // would land on <body> instead of returning here when a modal it opened
    // closes. A tooltip staying open on a focused control is expected anyway.
    const blur = (e) => { if (e.detail > 0) el.blur(); };
    el.addEventListener('click', blur);

    // Escape dismisses a visible tooltip (WCAG 1.4.13), whether it opened on
    // hover or focus, so it never has to stay over content the user wants to
    // read. Listening on document in the capture phase sees the key before
    // Modal's own Escape handler, and stopping it there means the first Escape
    // only closes the tooltip; the next one closes an enclosing dialog.
    const onEscape = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      // Detach now rather than on 'hidden', which only fires after the fade:
      // otherwise a second Escape pressed during it would be swallowed too.
      document.removeEventListener('keydown', onEscape, true);
      tip.hide();
    };
    const onShow = () => document.addEventListener('keydown', onEscape, true);
    const onHidden = () => document.removeEventListener('keydown', onEscape, true);
    el.addEventListener('show.bs.tooltip', onShow);
    el.addEventListener('hidden.bs.tooltip', onHidden);

    return () => {
      el.removeEventListener('click', blur);
      el.removeEventListener('show.bs.tooltip', onShow);
      el.removeEventListener('hidden.bs.tooltip', onHidden);
      document.removeEventListener('keydown', onEscape, true);
      // dispose() alone already removes the tip element and detaches all
      // listeners regardless of shown state. Calling hide() first is not
      // just redundant: hide() queues a callback to run after the CSS fade
      // transition ends, and dispose() nulls out every instance property
      // (including _activeTrigger) synchronously right after. When that
      // queued callback later fires on the now-disposed instance, it throws
      // trying to read _activeTrigger — reproducible by unmounting a
      // tooltip-wrapped element faster than the ~150ms fade (e.g. rapidly
      // toggling the About modal).
      tip.dispose();
      if (autoLabel) el.removeAttribute('aria-label');
    };
  }, [title, placement]);

  // cloneElement is deliberate here: the Bootstrap tooltip must attach to the
  // caller's own element. A wrapper node would break tooltip positioning
  // (Bootstrap reads the target's bounding box) and toolbar/flex layouts.
  // eslint-disable-next-line @eslint-react/no-clone-element
  return cloneElement(children, { ref });
}
