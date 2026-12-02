import { describe, expect, it } from 'vite-plus/test';

import { chromeNameProblems } from '#slides/check-chrome.ts';

/**
 * The active brand's declared names.
 */
const BRAND = { name: 'nocturne', chromeItems: ['page', 'classification'] };

describe('chromeNameProblems', () => {
  it('accepts a slide-wide switch or declared item names', () => {
    expect(chromeNameProblems(false, BRAND, 'slide')).toEqual([]);
    expect(chromeNameProblems({ page: false }, BRAND, 'slide')).toEqual([]);
  });

  it('accepts the reserved progress setting in the deck config', () => {
    expect(chromeNameProblems({ progress: true }, BRAND, 'deck')).toEqual([]);
    expect(chromeNameProblems({ progress: false }, BRAND, 'slide')).toEqual([
      expect.objectContaining({ code: 'chrome-unknown-item' }),
    ]);
  });

  it('reports the active brand and lists its valid names', () => {
    expect(chromeNameProblems({ Footer: 'Q4 2026' }, BRAND, 'deck')).toEqual([
      expect.objectContaining({
        code: 'chrome-unknown-item',
        message: 'chrome.Footer: The nocturne brand has no "Footer" chrome item.',
        fix: expect.stringContaining('page, classification, progress'),
      }),
    ]);
  });
});
