import type { ChromeTokens } from '@deckster/brand';

import { describe, expect, it } from 'vite-plus/test';

import {
  currentSectionTitle,
  formatPageNumber,
  planChrome,
  positionsCoveredByBox,
  type ChromeInput,
} from '#chrome/chrome-plan.ts';
import { splitLayout } from '#layouts/split-layout.tsx';

/**
 * Named chrome shared by the test slides.
 */
const CHROME: ChromeTokens = {
  items: {
    logo: { kind: 'logo', position: 'top-right', on: ['content'] },
    footer: { kind: 'text', position: 'bottom-right', text: '{title} · {date}', on: ['content'] },
    page: { kind: 'page', position: 'bottom-right', format: '{n} / {total}', on: ['content'] },
    classification: {
      kind: 'text',
      position: 'bottom',
      text: 'Confidential',
      keep: true,
      type: 'small',
      color: 'fg',
    },
  },
  progress: { show: true, edge: 'top', thickness: 3, on: ['content'] },
};

/**
 * Plans the third slide of a four-slide deck with a hidden second slide.
 */
function plan(overrides: Partial<ChromeInput> = {}): ReturnType<typeof planChrome> {
  return planChrome({
    chrome: CHROME,
    title: 'Board review',
    date: 'Q4 2026',
    index: 2,
    hidden: [false, true, false, false],
    frontmatter: {},
    bleed: [],
    ...overrides,
  });
}

describe('currentSectionTitle', () => {
  it('uses the most recent shown section on the divider itself and through later slides', () => {
    const slides = [
      { hidden: false, role: 'cover', title: 'Cover' },
      { hidden: false, role: 'section', title: 'First' },
      { hidden: true, role: 'section', title: 'Skipped' },
      { hidden: false, role: 'content', title: 'Details' },
      { hidden: false, role: 'content', frontmatter: { role: 'section' }, title: 'Second' },
      { hidden: false, role: 'closing', title: 'Close' },
    ] as const;
    expect(slides.map((_, index) => currentSectionTitle(slides, index))).toEqual([
      '',
      'First',
      'First',
      'First',
      'Second',
      'Second',
    ]);
  });

  it('skips untitled sections, file-name fallbacks and slides that override a section role', () => {
    const slides = [
      { hidden: false, role: 'section', title: 'First' },
      { hidden: false, role: 'section', title: '  ' },
      { hidden: false, role: 'section' },
      { hidden: false, role: 'section', title: 'file-name', titleFromId: true },
      { hidden: false, role: 'section', frontmatter: { role: 'content' }, title: 'Details' },
    ] as const;
    expect(currentSectionTitle(slides, 4)).toBe('First');
  });
});

describe('planChrome', () => {
  it('resolves brand items and style in declaration order, counting only shown slides', () => {
    const result = plan();
    expect(result.visible).toBe(true);
    expect(result.positions['bottom-right'].map(({ name, text }) => [name, text])).toEqual([
      ['footer', 'Board review · Q4 2026'],
      ['page', '2 / 3'],
    ]);
    expect(result.positions.bottom).toEqual([
      {
        name: 'classification',
        kind: 'text',
        text: 'Confidential',
        keep: true,
        type: 'small',
        color: 'fg',
      },
    ]);
    expect(result.pageText).toBe('2 / 3');
    expect(result.progress).toBe(2 / 3);
  });

  it('leaves the number out of hidden slides and keeps progress at the last shown slide', () => {
    expect(plan({ index: 1 }).pageText).toBe('');
    expect(plan({ index: 1 }).progress).toBe(1 / 3);
    expect(plan({ index: 0, hidden: [true, false, false, false] }).progress).toBe(0);
  });

  it('applies deck role rules and text, then lets the slide override its role or item text', () => {
    const deckChrome = {
      classification: { default: 'Internal', cover: 'Board only' },
      footer: { text: '{title}/{date}', on: ['closing'] },
      page: false,
      progress: { on: ['closing'] },
    } as const;
    const cover = plan({ role: 'cover', deckChrome, defaultChrome: false });
    expect(cover.positions.bottom[0]?.text).toBe('Board only');
    expect(cover.progressShown).toBe(false);

    const closing = plan({
      role: 'cover',
      deckChrome,
      frontmatter: { role: 'closing', chrome: { classification: 'Draft' } },
      date: undefined,
    });
    expect(closing.positions.bottom[0]?.text).toBe('Draft');
    expect(closing.positions['bottom-right'][0]?.text).toBe('Board review/');
    expect(closing.pageText).toBe('');
    expect(closing.progressShown).toBe(true);
  });

  it('keeps classification when regular chrome is off, unless the slide explicitly hides it', () => {
    for (const overrides of [
      { defaultChrome: false },
      { frontmatter: { chrome: false } },
    ] as const) {
      const result = plan(overrides);
      expect(result.visible).toBe(true);
      expect(result.positions.bottom[0]?.name).toBe('classification');
      expect(result.pageText).toBe('');
      expect(result.progressShown).toBe(false);
    }

    const result = plan({
      defaultChrome: false,
      frontmatter: { chrome: { classification: false } },
    });
    expect(result.visible).toBe(false);
    expect(result.removedKeepItems).toEqual(['classification']);
    expect(result.hiddenKeepItems).toEqual([]);
  });

  it('lets named layout switches override deck switches, and named slide switches win last', () => {
    const input = {
      deckChrome: { page: false, progress: false },
      layoutChrome: { page: true, progress: true, footer: false, classification: false },
      frontmatter: { chrome: { footer: 'Working copy', page: false } },
    } as const;
    expect(plan(input).positions['bottom-right'].map(({ name }) => name)).toEqual(['footer']);
    expect(plan(input).positions.bottom[0]?.name).toBe('classification');
    expect(plan(input).progressShown).toBe(true);
    expect(plan({ ...input, frontmatter: {} }).positions['bottom-right'][0]?.name).toBe('page');
  });

  it('lets chrome true enable regular items allowed for the current role', () => {
    const settings = { defaultChrome: false, frontmatter: { chrome: true } };
    expect(plan(settings).progressShown).toBe(true);
    expect(plan({ ...settings, role: 'cover' }).progressShown).toBe(false);
  });

  it('mirrors corner items before trying a keep item in the opposite band', () => {
    const items = {
      attention: { kind: 'text', position: 'bottom-right', text: 'Draft', keep: true },
    } as const;
    const chrome = { ...CHROME, items };
    expect(plan({ chrome, bleed: ['right'] }).positions['bottom-left'][0]?.name).toBe('attention');
    expect(plan({ chrome, bleed: ['bottom'] }).positions['top-right'][0]?.name).toBe('attention');
    expect(plan({ chrome, bleed: ['top', 'bottom'] }).hiddenKeepItems).toEqual(['attention']);
  });

  it('moves a centre label to the other band around a box and reports when both are covered', () => {
    const footer = [760, 1008, 400, 72] as const;
    const header = [760, 0, 400, 72] as const;
    expect(positionsCoveredByBox(footer)).toEqual(['bottom']);
    const moved = plan({ mediaBoxes: [footer], defaultChrome: false });
    expect(moved.positions.top[0]?.name).toBe('classification');

    const hidden = plan({ mediaBoxes: [footer], placedBoxes: [header], defaultChrome: false });
    expect(hidden.hiddenKeepItems).toEqual(['classification']);
    expect(hidden.visible).toBe(false);
  });

  it('leaves boxes flush with the safe area clear and mirrors regular chrome around corner coverage', () => {
    const margin = { x: 96, y: 72 };
    expect(
      plan({ margin, placedBoxes: [[1700, 72, 120, 936]] }).positions['top-right'],
    ).toHaveLength(1);
    const result = plan({ margin, placedBoxes: [[1700, 0, 120, 1080]] });
    expect(result.positions['top-left'][0]?.name).toBe('logo');
    expect(result.positions['bottom-left'].map(({ name }) => name)).toEqual(['footer', 'page']);
  });

  it('uses a named page box and supports the legacy layout key', () => {
    const box = [1700, 1000, 120, 40] as const;
    for (const layoutChrome of [{ page: box }, { pageNumber: box }]) {
      const result = plan({ layoutChrome });
      expect(result.pageBox).toEqual(box);
      expect(result.boxedPage).toMatchObject({ name: 'page', text: '2 / 3' });
      expect(result.positions['bottom-right'].map(({ name }) => name)).toEqual(['footer']);
    }
  });

  it('moves a regular boxed page to its corner when a placed box covers it', () => {
    const box = [760, 500, 400, 72] as const;
    const result = plan({ layoutChrome: { page: box }, placedBoxes: [box] });
    expect(result.boxedPage).toBeUndefined();
    expect(result.pageBox).toBeUndefined();
    expect(result.positions['bottom-right'].map(({ name }) => name)).toContain('page');
  });

  it('hides center chrome beside a bleeding split without covering the opposite corners', () => {
    for (const ratio of ['5:7', '1:1', '7:5']) {
      for (const side of ['left', 'right']) {
        const frontmatter = { layout: 'split', ratio, side, bleed: true };
        const bleed = splitLayout.bleed?.({ frontmatter, slots: ['media'] }) ?? [];
        const result = plan({ frontmatter, bleed });
        const open = side === 'left' ? 'right' : 'left';
        expect(result.hiddenKeepItems).toEqual(['classification']);
        expect(result.positions[`top-${open}`][0]?.name).toBe('logo');
        expect(splitLayout.bleed?.({ frontmatter, slots: ['body'] })).toEqual([]);
      }
    }
  });

  it('applies legacy skipFirst to the first shown slide and lets a later cover show chrome', () => {
    const chrome: ChromeTokens = {
      items: { page: { kind: 'page', position: 'bottom-right', format: '{n}' } },
      progress: { show: true, edge: 'bottom', thickness: 4 },
      legacySkipFirst: true,
    };
    const hidden = [true, false, false];
    expect(plan({ chrome, hidden, index: 1, role: 'content' }).visible).toBe(false);
    const laterCover = plan({ chrome, hidden, index: 2, role: 'cover' });
    expect(laterCover.pageText).toBe('2');
    expect(laterCover.progressShown).toBe(true);
  });

  it('does not re-expand placeholders substituted from the deck title', () => {
    expect(plan({ title: '$& {date}' }).positions['bottom-right'][0]?.text).toBe(
      '$& {date} · Q4 2026',
    );
    expect(formatPageNumber('No. {n} of {total}', 7, 16)).toBe('No. 7 of 16');
  });

  it('substitutes section titles once and keeps literal separators before the first section', () => {
    const deckChrome = { footer: '{section} / {title} / {date}' };
    expect(plan({ deckChrome }).positions['bottom-right'][0]?.text).toBe(
      ' / Board review / Q4 2026',
    );
    expect(plan({ deckChrome, section: '$& {title}' }).positions['bottom-right'][0]?.text).toBe(
      '$& {title} / Board review / Q4 2026',
    );
  });

  it('decorates occupied bands and applies the divider defaults', () => {
    const chrome = {
      ...CHROME,
      bands: { top: { background: 'surface', rule: true }, bottom: { rule: { width: 3 } } },
    } as const;
    expect(plan({ chrome }).bands).toEqual({
      top: { background: 'surface', rule: { color: 'border', width: 1 } },
      bottom: { rule: { color: 'border', width: 3 } },
    });
    expect(plan({ chrome, role: 'cover' }).bands.top).toBeUndefined();
    expect(plan({ chrome, logoAvailable: false }).bands.top).toBeUndefined();
    expect(plan({ chrome, bleed: ['bottom'] }).bands.bottom).toBeUndefined();
    expect(plan({ chrome: CHROME }).bands).toEqual({ top: undefined, bottom: undefined });
  });

  it('uses the final occupied position after a required item relocates', () => {
    const chrome = {
      ...CHROME,
      bands: { top: { background: 'bg', rule: false }, bottom: { rule: true } },
    } as const;
    const result = plan({ chrome, bleed: ['bottom'], defaultChrome: false });
    expect(result.bands.top).toEqual({ background: 'bg', rule: undefined });
    expect(result.bands.bottom).toBeUndefined();
  });

  it('honors explicit named slide overrides even on roles excluded by on', () => {
    const result = plan({
      role: 'cover',
      defaultChrome: false,
      frontmatter: { chrome: { footer: 'Presented to the Board', logo: true } },
    });
    expect(result.positions['bottom-right'].map(({ name, text }) => ({ name, text }))).toEqual([
      { name: 'footer', text: 'Presented to the Board' },
    ]);
    expect(result.positions['top-right'].map(({ name }) => name)).toEqual(['logo']);
  });

  it('records blank or empty-placeholder overrides on keep items as removed', () => {
    const blank = plan({
      frontmatter: { chrome: { classification: '   ' } },
    });
    expect(blank.positions.bottom).toEqual([]);
    expect(blank.removedKeepItems).toEqual(['classification']);

    const emptyPlaceholder = plan({
      date: undefined,
      frontmatter: { chrome: { classification: '{date}' } },
    });
    expect(emptyPlaceholder.positions.bottom).toEqual([]);
    expect(emptyPlaceholder.removedKeepItems).toEqual(['classification']);
  });
});
