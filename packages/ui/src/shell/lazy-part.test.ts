// The shell's lazy parts (UI-13c, UI-13b): asked for once, and again after a chunk that didn't come.
import { describe, expect, it, vi } from 'vitest';
import { lazyPart } from './lazy-part.ts';

describe('lazyPart', () => {
  it('is asked for once, whoever asks; its views are there when it is', async () => {
    const fetch = vi.fn(() => Promise.resolve({ name: 'views' }));
    const part = lazyPart(fetch);
    expect(part.views.get()).toBeNull();
    await Promise.all([part.load(), part.load()]);
    await part.load();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(part.views.get()).toEqual({ name: 'views' });
  });

  it('a chunk that fails tells who waited, and is asked for again the next time', async () => {
    const fetch = vi.fn(() => Promise.resolve('views'));
    fetch.mockRejectedValueOnce(new Error('offline'));
    const part = lazyPart(fetch);
    await expect(part.load()).rejects.toThrow('offline');
    expect(part.views.get()).toBeNull();
    await part.load();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(part.views.get()).toBe('views');
  });
});
