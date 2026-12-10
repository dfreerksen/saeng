// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useZoomFactor } from '../../../src/renderer/js/useZoomFactor.js';

afterEach(() => {
  delete window.electronAPI;
});

describe('useZoomFactor', () => {
  it('reads the current zoom factor', () => {
    window.electronAPI = { app: { getZoomFactor: () => 1.5 } };
    const { result } = renderHook(() => useZoomFactor());
    expect(result.current).toBe(1.5);
  });

  it('re-reads the zoom factor when the window resizes', () => {
    const getZoomFactor = vi.fn().mockReturnValue(1);
    window.electronAPI = { app: { getZoomFactor } };
    const { result } = renderHook(() => useZoomFactor());
    getZoomFactor.mockReturnValue(2.07);
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(result.current).toBe(2.07);
  });

  it('falls back to 1 when the zoom factor is unavailable or invalid', () => {
    window.electronAPI = { app: {} };
    expect(renderHook(() => useZoomFactor()).result.current).toBe(1);
    window.electronAPI = { app: { getZoomFactor: () => 0 } };
    expect(renderHook(() => useZoomFactor()).result.current).toBe(1);
  });

  it('stops listening when unmounted', () => {
    const getZoomFactor = vi.fn().mockReturnValue(1);
    window.electronAPI = { app: { getZoomFactor } };
    const { unmount } = renderHook(() => useZoomFactor());
    unmount();
    getZoomFactor.mockClear();
    window.dispatchEvent(new Event('resize'));
    expect(getZoomFactor).not.toHaveBeenCalled();
  });
});
