import { afterEach, describe, expect, it } from 'vitest';
import { getContentRepository, setContentRepository } from '../../src/core/content';

/**
 * The content repository is one object for the life of the application.
 *
 * The screens write `const repo = getContentRepository()` in the component body and `useCallback(load, [repo])` under
 * it. A fresh instance per call meant a fresh `load` per render, so `useEffect(load, [load])` re-ran after every render
 * and the screen never left «جارٍ تحميل السجل…». The owner filmed exactly that on 30 December, after several taps on
 * «تحديث». Identity is the property, so identity is what this pins.
 */
describe('the content repository', () => {
  afterEach(() => setContentRepository(null));

  it('is the same object on every call', () => {
    expect(getContentRepository()).toBe(getContentRepository());
  });

  it('gives way to an injected repository, and forgets it when cleared', () => {
    const fake = { isConfigured: true } as never;
    setContentRepository(fake);
    expect(getContentRepository()).toBe(fake);
    setContentRepository(null);
    expect(getContentRepository()).not.toBe(fake);
  });
});
