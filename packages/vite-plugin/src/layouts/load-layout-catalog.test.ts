import { defineLayoutContract } from '@deckster/engine/layout';
import * as kitCatalog from '@deckster/kit/catalog';
import { NodeFileSystem } from '@effect/platform-node';
import { describe, expect, it, layer } from '@effect/vitest';
import { Effect, FileSystem, Schema } from 'effect';
import path from 'node:path';
import { vi } from 'vite-plus/test';

import { loadDeckBrand } from '#brand/load-deck-brand.ts';
import { FIXTURE_WORKSPACE } from '#layouts/brand-workspace.fixture.ts';
import { checkContract } from '#layouts/check-contract.ts';
import { loadLayoutCatalog, mergeLayoutCatalog } from '#layouts/load-layout-catalog.ts';
import { splitContract } from '#layouts/test-catalog.fixture.ts';

vi.mock(import('@deckster/kit/catalog'), async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, checkReplacement: vi.fn(original.checkReplacement) };
});

/**
 * Stands in for `checkReplacement` on a replacement whose schema throws a defect.
 */
function throwingCheck(): never {
  throw new TypeError('schema blew up');
}

layer(NodeFileSystem.layer)('loadLayoutCatalog', (it) => {
  it.effect('checks the displaced brand code layout’s limit cases against a deck replacement', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: 'deck-layout-limits-' });
      const brandDir = path.join(root, 'brands/demo/layouts/kpi-wall');
      yield* fs.makeDirectory(brandDir, { recursive: true });
      const limitFile = path.join(brandDir, 'limits.ts');
      yield* fs.writeFileString(
        limitFile,
        "export default [{ name: 'two-columns', frontmatter: { columns: 2 }, filled: [] }];\n",
      );
      const original = defineLayoutContract({
        name: 'kpi-wall',
        description: 'KPI wall.',
        schema: Schema.Struct({ columns: Schema.Literals([2, 3]) }),
        slots: { body: { description: 'The figures.', required: true, accepts: ['text'] } },
        budget: {},
        example: { frontmatter: { columns: 3 }, body: 'Figures.\n' },
      });
      const deck = 'decks/talk/layouts/kpi-wall/contract.ts';
      const merged = yield* mergeLayoutCatalog(undefined, {
        local: [
          {
            source: 'brand-code:demo',
            ref: {
              file: path.join(brandDir, 'contract.ts'),
              displayPath: 'brands/demo/layouts/kpi-wall/contract.ts',
            },
            exported: original,
          },
          {
            source: 'deck:talk',
            ref: { file: path.join(root, deck), displayPath: deck },
            exported: {
              ...original,
              replaces: true,
              schema: Schema.Struct({ columns: Schema.Literal(3) }),
            },
          },
        ],
      });
      expect(merged.index.get('kpi-wall')?.source).toBe('brand-code:demo');
      expect(merged.clashes).toEqual([
        expect.objectContaining({
          code: 'layout-replace-breaks',
          message: expect.stringContaining('two-columns'),
        }),
      ]);
    }),
  );
  it.effect('loads the engine catalog, then the kit catalog over it', () =>
    Effect.gen(function* () {
      const catalog = yield* loadLayoutCatalog();
      expect(catalog.get('default')?.source).toBe('@deckster/kit');
      expect(Object.keys(catalog.get('default')?.contract.slots ?? {})).toEqual(['body']);
    }),
  );

  it.effect('appends the brand layouts after the kit catalog, from the brand source', () =>
    Effect.gen(function* () {
      const { tokens, layoutsFile } = yield* loadDeckBrand(FIXTURE_WORKSPACE, 'fx-brand');
      const catalog = yield* loadLayoutCatalog(undefined, { brand: tokens, layoutsFile });
      const names = [...catalog.keys()];
      expect(names.at(-1)).toBe('fx-cover');
      expect(catalog.get('fx-cover')?.source).toBe('brand:fx-brand');
      expect(catalog.get('title')?.source).toBe('@deckster/kit');
      expect(Object.keys(catalog.get('fx-cover')?.contract.slots ?? {})).toEqual(['body']);
    }),
  );

  it.effect('loads no brand layouts without a brand', () =>
    Effect.gen(function* () {
      const catalog = yield* loadLayoutCatalog();
      expect(catalog.has('fx-cover')).toBe(false);
    }),
  );

  it.effect('loads a title-only brand layout whose generated example has no body', () =>
    Effect.gen(function* () {
      const { tokens } = yield* loadDeckBrand(FIXTURE_WORKSPACE, 'fx-brand');
      const [cover] = tokens.layouts;
      const brand = { ...tokens, layouts: [{ ...cover!, fallback: 'default', regions: [] }] };
      const catalog = yield* loadLayoutCatalog([], { brand });
      expect(catalog.get('fx-cover')?.contract.example).toEqual({
        frontmatter: { title: 'Hello, deck' },
        body: '\n',
      });
    }),
  );

  it.effect('rejects a brand layout named like a kit layout, naming the brand file', () =>
    Effect.gen(function* () {
      const { tokens, layoutsFile } = yield* loadDeckBrand(FIXTURE_WORKSPACE, 'fx-brand');
      const [cover] = tokens.layouts;
      const clashing = { ...tokens, layouts: [{ ...cover!, name: 'title' }] };
      const error = yield* Effect.flip(
        loadLayoutCatalog(undefined, { brand: clashing, layoutsFile }),
      );
      expect(error.message).toContain('Invalid brand layouts in brands/fx-brand/layouts.ts:');
      expect(error.id).toBe(layoutsFile);
      expect(error.message).toContain('Fix:');
    }),
  );

  it.effect('rejects a brand layout whose fallback is not a layout', () =>
    Effect.gen(function* () {
      const { tokens } = yield* loadDeckBrand(FIXTURE_WORKSPACE, 'fx-brand');
      const [cover] = tokens.layouts;
      const lost = { ...tokens, layouts: [{ ...cover!, fallback: 'no-such-layout' }] };
      const error = yield* Effect.flip(loadLayoutCatalog(undefined, { brand: lost }));
      expect(error.problems.length).toBeGreaterThan(0);
      expect(error.message).toContain('no-such-layout');
    }),
  );

  it.effect('leaves out a replacement whose check throws, as a problem, and loads the rest', () =>
    Effect.gen(function* () {
      vi.mocked(kitCatalog.checkReplacement).mockImplementationOnce(throwingCheck);
      const kit = yield* loadLayoutCatalog();
      const exported = { ...kit.get('content')?.contract, replaces: true };
      const file = '/x/decks/talk/layouts/content/contract.ts';
      const ref = { file, displayPath: 'decks/talk/layouts/content/contract.ts' };
      const merged = yield* mergeLayoutCatalog(undefined, {
        local: [{ source: 'deck:talk', ref, exported }],
      });
      expect(merged.index.get('content')?.source).toBe('@deckster/kit');
      expect(merged.clashes).toEqual([
        {
          code: 'layout-replace-breaks',
          file,
          layout: 'content',
          message:
            'The code layout "content" (decks/talk/layouts/content/contract.ts) replaces the ' +
            'content layout of @deckster/kit, and checking it against that layout threw: schema ' +
            'blew up',
          fix: "Make the replacement's schema and `checks` report problems instead of throwing.",
        },
      ]);
    }),
  );

  it.effect('names a catalog module whose default export is not a catalog', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: 'deck-catalog-' });
      const file = path.join(dir, 'catalog.mjs');
      yield* fs.writeFileString(file, 'export default 42;\n');
      const error = yield* Effect.flip(loadLayoutCatalog([file]));
      expect(error.message).toContain(`Invalid layout catalog in ${file}:`);
      expect(error.message).toContain('Fix: Export `defineLayoutCatalog({ source, layouts');
    }),
  );
});

describe('checkContract', () => {
  it('accepts a valid contract', () => {
    expect(checkContract(splitContract)).toEqual([]);
  });

  it('accepts `replaces: true` and nothing else there', () => {
    expect(checkContract({ ...splitContract, replaces: true })).toEqual([]);
    expect(checkContract({ ...splitContract, replaces: 'yes' })).toEqual([
      {
        message: 'Layout "split": `replaces` is "yes", not `true`.',
        fix:
          'Write `replaces: true` to replace the kit layout of the same name, or leave ' +
          '`replaces` out.',
      },
    ]);
  });

  it('reports every problem with a contract, each with a fix', () => {
    const problems = checkContract({
      ...splitContract,
      name: 'Two Columns',
      surface: 'Accent',
      schema: Schema.Struct({ title: Schema.String }),
      slots: {
        Left: { description: 'x', accepts: ['bullets'] },
        notes: { description: 'y', accepts: [] },
      },
      budget: { right: { maxWords: 10 }, Left: { maxLines: 0 } },
      example: { frontmatter: { colour: 'red' }, body: '' },
    });
    expect(problems.map((problem) => problem.message)).toEqual([
      'Layout "Two Columns": the name is not kebab-case.',
      'Layout "Two Columns": the default surface is not a kebab-case surface name.',
      'Layout "Two Columns" redefines the "title" field, which every slide has.',
      'Layout "Two Columns": the slot name "Left" is not camelCase.',
      'Layout "Two Columns": the slot "notes" would be written <Notes>, a built-in component.',
      'Layout "Two Columns": the slot "notes" accepts nothing.',
      'Layout "Two Columns" budgets "right", which is not one of its slots.',
      'Layout "Two Columns": the "Left" budget\'s "maxLines" is not a limit the build knows, or not a positive integer.',
      'Layout "Two Columns": the "Left" budget sets maxLines, but the slot holds prose, whose lines depend on the brand\'s type size.',
      'Layout "Two Columns": the example has no body.',
      'Layout "Two Columns": example frontmatter: "colour" is not a frontmatter field.',
      'Layout "Two Columns": example frontmatter: layout: Expected a layout name in kebab-case, such as "request-flow", got "Two Columns".',
      'Layout "Two Columns": example frontmatter: title is required.',
    ]);
  });
});
