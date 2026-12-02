import { FRAMEWORK_ROOT } from '@deckster/brand/node';
import { loadLayoutCatalog } from '@deckster/vite-plugin';
import { NodeFileSystem } from '@effect/platform-node';
import { describe, expect, it, layer } from '@effect/vitest';
import { Effect } from 'effect';

import {
  describeCatalog,
  describeReplacement,
  exampleMdx,
  listLayouts,
} from '#layouts/list-layouts.ts';

layer(NodeFileSystem.layer)('listLayouts', (it) => {
  it.effect('prints the full contract of every layout the hello deck can use', () =>
    Effect.gen(function* () {
      const catalog = yield* listLayouts(FRAMEWORK_ROOT, 'hello');
      expect(catalog.slideFrontmatter).toMatchObject({
        type: 'object',
        additionalProperties: false,
      });
      expect(Object.keys(catalog.slideFrontmatter.properties ?? {})).toEqual([
        'layout',
        'title',
        'surface',
        'background',
        'budget',
        'transition',
        'hidden',
        'role',
        'chrome',
      ]);
      const layout = catalog.layouts.find((entry) => entry.name === 'default');
      expect(layout).toMatchObject({
        source: '@deckster/kit',
        frontmatter: { type: 'object', properties: {}, additionalProperties: false },
        slots: { body: { tag: null, required: true } },
        budget: { body: { maxWords: 80, maxBullets: 6 } },
        variants: [],
        title: null,
        surface: null,
        pptx: { type: 'content', placeholders: expect.any(Array) },
      });
      expect(layout?.example.mdx).toMatch(/^---\nlayout: default\ntitle: How steps work\n/);
    }),
  );

  it.effect(
    'prints each field with its default and choices, the title limit and the variants',
    () =>
      Effect.gen(function* () {
        const catalog = yield* listLayouts(FRAMEWORK_ROOT, 'hello');
        const split = catalog.layouts.find((entry) => entry.name === 'split');
        expect(split?.fields['ratio']).toEqual({
          required: false,
          default: '1:1',
          allowed: ['1:1', '5:7', '7:5'],
          hint: expect.stringContaining('ratio: 5:7'),
        });
        expect(split?.fields['bleed']).toMatchObject({ default: false, allowed: [true, false] });
        expect(split?.fields).not.toHaveProperty('chrome');
        expect(split).toMatchObject({ role: 'content', defaultChrome: true });
        expect(split?.frontmatter).toMatchObject({ properties: { side: { default: 'right' } } });
        expect(split?.title).toEqual({ required: true, maxChars: expect.any(Number) });
        expect(split?.variants.map((variant) => variant.name)).toContain('ratio 5:7');
        const section = catalog.layouts.find((entry) => entry.name === 'section');
        expect(section).toMatchObject({
          surface: 'accent',
          role: 'section',
          defaultChrome: false,
        });
        const stats = catalog.layouts.find((entry) => entry.name === 'stats');
        expect(stats?.fields['stats']).toMatchObject({ required: true, default: null });
      }),
  );

  it.effect('adds the fallback and label of a brand layout and leaves them null for the rest', () =>
    Effect.gen(function* () {
      const base = (yield* loadLayoutCatalog()).get('default');
      if (base === undefined) {
        return expect.fail('The catalog has no default layout.');
      }

      const catalog = new Map([
        ['default', base],
        [
          'acme-cover',
          { contract: { ...base.contract, name: 'acme-cover' }, source: 'brand:acme' },
        ],
      ]);
      const info = describeCatalog(catalog, {
        layouts: [{ name: 'acme-cover', fallback: 'title', label: 'Cover' }] as never,
      });
      expect(info.layouts.map((layout) => [layout.source, layout.fallback, layout.label])).toEqual([
        ['@deckster/kit', null, null],
        ['brand:acme', 'title', 'Cover'],
      ]);
    }),
  );

  it.effect('adds replaces to a code layout that replaces another and to no other layout', () =>
    Effect.gen(function* () {
      const base = (yield* loadLayoutCatalog()).get('default');
      if (base === undefined) {
        return expect.fail('The catalog has no default layout.');
      }

      const catalog = new Map([
        ['default', base],
        [
          'title',
          {
            contract: { ...base.contract, name: 'title' },
            source: 'brand-code:acme',
            replaces: '@deckster/kit',
          },
        ],
      ]);
      const { layouts } = describeCatalog(catalog);
      expect(layouts.map((layout) => layout.replaces)).toEqual([undefined, '@deckster/kit']);
      expect(Object.keys(layouts[0] ?? {})).not.toContain('replaces');
      expect(JSON.parse(JSON.stringify(layouts[1]))).toMatchObject({ replaces: '@deckster/kit' });
    }),
  );

  it.effect('names the deck that does not exist', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(listLayouts(FRAMEWORK_ROOT, 'nope'));
      expect(error.message).toContain('There is no decks/nope/deck.config.ts.');
    }),
  );
});

describe('describeReplacement', () => {
  it('says what a layout replaces in plain words, and nothing for a layout that replaces none', () => {
    expect(describeReplacement({ name: 'title', replaces: '@deckster/kit' })).toBe(
      "replaces the kit's title",
    );
    expect(describeReplacement({ name: 'default', replaces: '@deckster/engine' })).toBe(
      "replaces the engine's default",
    );
    expect(describeReplacement({ name: 'title', replaces: '@acme/layouts' })).toBe(
      'replaces title from @acme/layouts',
    );
    expect(describeReplacement({ name: 'title' })).toBeUndefined();
  });
});

describe('exampleMdx', () => {
  it('writes lists of fields as block YAML, one field per line, with the comments last', () => {
    const mdx = exampleMdx(
      {
        layout: 'agenda',
        title: 'Today',
        current: 2,
        items: [
          { title: 'Why Eastgate', time: '5 min' },
          { title: 'The ask: a capital line', detail: 'Three posts' },
        ],
        tags: ['a', 'b'],
        empty: [],
      },
      'Body.',
      ['photo: ../assets/dana.jpg'],
    );
    expect(mdx).toBe(
      [
        '---',
        'layout: agenda',
        'title: Today',
        'current: 2',
        'items:',
        '  - title: Why Eastgate',
        '    time: 5 min',
        '  - title: "The ask: a capital line"',
        '    detail: Three posts',
        'tags:',
        '  - a',
        '  - b',
        'empty: []',
        '# photo: ../assets/dana.jpg',
        '---',
        '',
        'Body.',
        '',
      ].join('\n'),
    );
  });

  it('quotes strings YAML would read back as a number, a boolean or null', () => {
    const mdx = exampleMdx({ layout: 'columns', note: '2028', flag: 'true', none: 'null' }, '', []);
    expect(mdx).toContain('note: "2028"');
    expect(mdx).toContain('flag: "true"');
    expect(mdx).toContain('none: "null"');
  });
});
