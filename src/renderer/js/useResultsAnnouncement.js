import { useEffect, useRef, useState } from 'react';

// Text for a polite live region that tells screen reader users what a search
// or filter did ("Requests shown: 4", "No matches"), which otherwise changes
// the list silently (WCAG 4.1.3).
//
// `key` identifies what the user asked for (e.g. filter + query). Once it has
// stopped changing for `delayMs`, the announcement becomes `text` as it is at
// that point, so typing isn't read out letter by letter. Changes to `text`
// alone (say, new log entries arriving) are not announced, and neither is the
// initial render.
export function useResultsAnnouncement(key, text, delayMs = 500) {
  const [request, setRequest] = useState(0);
  const [announced, setAnnounced] = useState({ request: 0, text: '' });
  const isFirstRun = useRef(true);

  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      return undefined;
    }
    const timer = setTimeout(() => setRequest((n) => n + 1), delayMs);
    return () => clearTimeout(timer);
  }, [key, delayMs]);

  // Adjust-state-during-render: take the text for this request once.
  if (announced.request !== request) {
    setAnnounced({ request, text });
  }
  return announced.text;
}
