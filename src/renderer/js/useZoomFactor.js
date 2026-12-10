import { useEffect, useState } from 'react';

function readZoomFactor() {
  const factor = window.electronAPI.app.getZoomFactor?.();
  return typeof factor === 'number' && factor > 0 ? factor : 1;
}

// The window's current page zoom (1 = 100%, 2 = 200%). Zooming in or out
// (View → Zoom, Cmd/Ctrl and +/-) changes the page's width in CSS pixels,
// which fires a resize event, so that is when it's re-read.
export function useZoomFactor() {
  const [zoomFactor, setZoomFactor] = useState(readZoomFactor);

  useEffect(() => {
    const update = () => setZoomFactor(readZoomFactor());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return zoomFactor;
}
