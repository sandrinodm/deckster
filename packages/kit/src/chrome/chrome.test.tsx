// @vitest-environment happy-dom
import type { BrandLayoutTokens, ChromeTokens } from '@deckster/brand';
import type { LayoutDefinition, SlideMeta } from '@deckster/engine';

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { Chrome } from '#chrome/chrome.tsx';
import { COVER_LAYOUT, PHOTO_LAYOUT } from '#layouts/brand-layout.fixture.ts';
import { brandLayoutDefinitions } from '#layouts/brand-layout.tsx';

/**
 * The deck state read by the real chrome component.
 */
const view = vi.hoisted(() => ({
  index: 0,
  entries: [] as Partial<SlideMeta>[],
  layouts: [] as BrandLayoutTokens[],
  layoutDefs: new Map<string, LayoutDefinition>(),
  chrome: null as ChromeTokens | null,
}));

vi.mock('@deckster/engine', async (original) => ({
  ...(await original<typeof import('@deckster/engine')>()),
  useDeck: () => ({
    manifest: {
      date: 'Q4 2026',
      slides: view.entries.map((slideMeta) => ({ module: { slideMeta } })),
    },
    slides: view.entries.map(({ role, title }) => ({ role, title, hidden: false })),
    position: { slide: view.index },
  }),
  useLayouts: () => view.layoutDefs,
  useStatic: () => false,
}));

vi.mock('@deckster/brand/runtime', () => ({
  getBrand: () => ({
    brand: {
      chrome: view.chrome,
      layouts: view.layouts,
      spacing: { margin: { x: 128, y: 112 } },
      motion: { transition: { kind: 'fade', duration: 300 } },
    },
    logo: { shown: false },
  }),
}));

describe('Chrome', () => {
  const container = document.createElement('div');
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    view.index = 0;
    view.entries = [];
    view.layouts = [];
    view.layoutDefs = new Map();
    view.chrome = { items: {}, progress: { show: false, edge: 'bottom', thickness: 3 } };
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  /**
   * Renders the chrome at the requested slide, retaining React's transition state.
   */
  function show(index: number): void {
    view.index = index;
    act(() => root.render(<Chrome />));
  }

  it('only yields required text to a filled brand-layout media slot', () => {
    const layout: BrandLayoutTokens = {
      ...PHOTO_LAYOUT,
      regions: [
        {
          bind: { slot: 'media' },
          kind: 'media',
          box: [0, 0, 1920, 1080],
          align: 'start',
          anchor: 'start',
          fit: 'cover',
          type: undefined,
          color: undefined,
          treatment: undefined,
        },
      ],
    };
    view.layouts = [layout];
    view.layoutDefs = new Map(brandLayoutDefinitions([layout]).map((def) => [def.name, def]));
    view.entries = [
      { frontmatter: { layout: layout.name }, slots: [] },
      { frontmatter: { layout: layout.name }, slots: ['media'] },
    ];
    view.chrome = {
      items: {
        classification: { kind: 'text', position: 'bottom', text: 'Confidential', keep: true },
      },
      progress: { show: false, edge: 'bottom', thickness: 3 },
    };

    show(0);
    expect(container.querySelector('.kit-chrome-layer')?.textContent).toBe('Confidential');
    expect(container.querySelector('.kit-chrome')?.getAttribute('data-chrome-hidden-keep')).toBe(
      '',
    );

    show(1);
    expect(container.querySelector('[data-entering="true"]')?.textContent).toBe('');
    expect(container.querySelector('.kit-chrome')?.getAttribute('data-chrome-hidden-keep')).toBe(
      'classification',
    );
  });

  it('uses the winning registration for layout chrome and bleed', () => {
    view.layouts = [COVER_LAYOUT];
    view.entries = [{ frontmatter: { layout: COVER_LAYOUT.name }, slots: [] }];
    view.chrome = {
      items: { page: { kind: 'page', position: 'bottom-right', format: '{n}' } },
      progress: { show: false, edge: 'bottom', thickness: 3 },
    };

    view.layoutDefs = new Map(brandLayoutDefinitions([COVER_LAYOUT]).map((def) => [def.name, def]));
    show(0);
    expect(container.querySelector('.kit-numeric')).toBeNull();

    const bleed = vi.fn(() => []);
    const replacement: LayoutDefinition = {
      name: COVER_LAYOUT.name,
      component: () => null,
      bleed,
    };
    view.layoutDefs = new Map([[replacement.name, replacement]]);
    show(0);
    expect(container.querySelector('.kit-numeric')?.textContent).toBe('1');
    expect(bleed).toHaveBeenCalled();
  });

  it('renders exact page token spans and cross-fades only when the format changes', () => {
    view.entries = [
      { frontmatter: { layout: 'default' } },
      { frontmatter: { layout: 'default' } },
      { frontmatter: { layout: 'default', chrome: { page: 'Appendix {date} · {n} / {total}' } } },
    ];
    view.chrome = {
      items: { page: { kind: 'page', position: 'top', format: '{date} · {n} / {total}' } },
      progress: { show: false, edge: 'bottom', thickness: 3 },
    };
    show(0);
    const page = container.querySelector('[data-chrome-page-format]');
    expect(page?.textContent).toBe('Q4 2026 · 1 / 3');
    expect(page?.querySelector('[data-chrome-token="page-number"]')?.textContent).toBe('1');
    expect(page?.querySelector('[data-chrome-token="page-total"]')?.textContent).toBe('3');

    show(1);
    expect(container.querySelectorAll('.kit-chrome-layer')).toHaveLength(1);
    expect(container.querySelector('[data-chrome-page-format]')).toBe(page);
    expect(page?.textContent).toBe('Q4 2026 · 2 / 3');

    show(2);
    expect(container.querySelector('[data-leaving="true"]')?.textContent).toBe('Q4 2026 · 2 / 3');
    expect(container.querySelector('[data-entering="true"]')?.textContent).toBe(
      'Appendix Q4 2026 · 3 / 3',
    );
  });

  it('cross-fades a page item when its section changes', () => {
    view.entries = [
      { role: 'section', title: 'Phase 1' },
      { role: 'content', title: 'Review' },
      { role: 'section', title: 'Phase 2' },
    ];
    view.chrome = {
      items: { page: { kind: 'page', position: 'bottom', format: '{section} / {n}' } },
      progress: { show: false, edge: 'bottom', thickness: 3 },
    };
    show(0);
    show(1);
    expect(container.querySelectorAll('.kit-chrome-layer')).toHaveLength(1);
    expect(container.querySelector('.kit-chrome-layer')?.textContent).toBe('Phase 1 / 2');

    show(2);
    expect(container.querySelector('[data-leaving="true"]')?.textContent).toBe('Phase 1 / 2');
    expect(container.querySelector('[data-entering="true"]')?.textContent).toBe('Phase 2 / 3');
  });
});
