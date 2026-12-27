import { describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RELOAD_KEY,
  CHUNK_RELOAD_WINDOW_MS,
  clearChunkRecovery,
  installChunkRecovery,
} from '../../src/app/chunkRecovery';

/**
 * The deploy-time failure the person actually meets: a page already open asks for a chunk file the new deploy
 * removed. Vite dispatches `vite:preloadError` before it throws; the page has to reload itself exactly once, and
 * then stop — a second reload inside the window is a loop, not a recovery.
 */
function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    map,
  };
}

const preloadError = () => new Event('vite:preloadError', { cancelable: true });

describe('stale chunk recovery', () => {
  it('reloads once for the first stale chunk and swallows the error', () => {
    const storage = fakeStorage();
    const reload = vi.fn();
    const uninstall = installChunkRecovery({ storage, now: () => 1_000, reload });
    const event = preloadError();

    window.dispatchEvent(event);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe('1000');
    uninstall();
  });

  it('does not reload a second time inside the window, so the route can explain itself', () => {
    const storage = fakeStorage();
    const reload = vi.fn();
    let clock = 5_000;
    const uninstall = installChunkRecovery({ storage, now: () => clock, reload });

    window.dispatchEvent(preloadError());
    clock += CHUNK_RELOAD_WINDOW_MS - 1;
    const second = preloadError();
    window.dispatchEvent(second);

    expect(reload).toHaveBeenCalledTimes(1);
    // The error is left alone, which is what lets the router draw its own screen instead of a blank page.
    expect(second.defaultPrevented).toBe(false);
    uninstall();
  });

  it('reloads again for a later deploy once the window has passed', () => {
    const storage = fakeStorage();
    const reload = vi.fn();
    let clock = 5_000;
    const uninstall = installChunkRecovery({ storage, now: () => clock, reload });

    window.dispatchEvent(preloadError());
    clock += CHUNK_RELOAD_WINDOW_MS + 1;
    window.dispatchEvent(preloadError());

    expect(reload).toHaveBeenCalledTimes(2);
    uninstall();
  });

  it('forgets the last reload when the person asks for one, so the next stale chunk reloads again', () => {
    const storage = fakeStorage();
    const reload = vi.fn();
    const uninstall = installChunkRecovery({ storage, now: () => 9_000, reload });

    window.dispatchEvent(preloadError());
    clearChunkRecovery(storage);
    window.dispatchEvent(preloadError());

    expect(reload).toHaveBeenCalledTimes(2);
    uninstall();
  });
});
