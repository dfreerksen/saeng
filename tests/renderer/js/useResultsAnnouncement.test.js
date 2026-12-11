// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useResultsAnnouncement } from '../../../src/renderer/js/useResultsAnnouncement.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useResultsAnnouncement', () => {
  it('announces nothing on the first render', () => {
    const { result } = renderHook(() => useResultsAnnouncement('all', 'Requests shown: 3'));
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current).toBe('');
  });

  it('announces the text once the key has stopped changing', () => {
    const { result, rerender } = renderHook(({ k, text }) => useResultsAnnouncement(k, text), {
      initialProps: { k: '', text: 'Requests shown: 3' },
    });
    rerender({ k: 'a', text: 'Requests shown: 2' });
    act(() => { vi.advanceTimersByTime(300); });
    rerender({ k: 'ap', text: 'Requests shown: 1' });
    act(() => { vi.advanceTimersByTime(300); });
    expect(result.current).toBe(''); // still typing
    act(() => { vi.advanceTimersByTime(300); });
    expect(result.current).toBe('Requests shown: 1');
  });

  it('does not re-announce when only the text changes', () => {
    const { result, rerender } = renderHook(({ k, text }) => useResultsAnnouncement(k, text), {
      initialProps: { k: '', text: 'Requests shown: 3' },
    });
    rerender({ k: 'json', text: 'Requests shown: 2' });
    act(() => { vi.advanceTimersByTime(600); });
    expect(result.current).toBe('Requests shown: 2');
    rerender({ k: 'json', text: 'Requests shown: 5' }); // e.g. new log entries
    act(() => { vi.advanceTimersByTime(600); });
    expect(result.current).toBe('Requests shown: 2');
  });
});
