import { LIMIT_CASES } from '@deckster/kit/limit-cases';
import { NodeServices } from '@effect/platform-node';
import { describe, expect, it } from '@effect/vitest';
import { Effect } from 'effect';
import fs from 'node:fs';
import path from 'node:path';

import type { LayoutsOwner } from '#layouts/layouts-owner.ts';

import { runCaptured } from '#cli.fixture.ts';
import { diffLayout } from '#layouts/eject/diff-layout.ts';
import { ejectLayouts } from '#layouts/eject/eject-layouts.ts';
import { readEjectSource, transformLayout } from '#layouts/eject/eject-transform.ts';
import { EJECT_BRAND, ejectWorkspace } from '#layouts/eject/eject-workspace.fixture.ts';
import { provenanceFiles, readProvenance, sha256 } from '#layouts/eject/provenance.ts';

/**
 * Room for the brand and the deck configs to load on a busy machine; no test here opens a browser.
 */
const TEST_TIMEOUT_MS = 120_000;

/**
 * A small deck of the repository, copied into the workspace for the deck case.
 */
const DECK = 'hello';

/**
 * The brand the brand cases use.
 */
const BRAND: LayoutsOwner = { kind: 'brand', name: EJECT_BRAND };

/**
 * Runs a test body in a scratch workspace that is removed afterwards.
 *
 * @param body - The test, given the workspace root.
 */
function inWorkspace<A, E>(
  body: (root: string) => Effect.Effect<A, E, NodeServices.NodeServices>,
): Effect.Effect<A, E> {
  return Effect.suspend(() => {
    const root = ejectWorkspace('deck-diff-', [DECK]);
    return body(root).pipe(
      Effect.provide(NodeServices.layer),
      Effect.ensuring(Effect.sync(() => fs.rmSync(root, { recursive: true, force: true }))),
    );
  });
}

/**
 * Writes the files of a provenance folder into a layout folder.
 *
 * @param layoutDir - The layout folder.
 * @param files - The folder's files by path relative to `.eject/`.
 */
function writeProvenance(layoutDir: string, files: Readonly<Record<string, string>>): void {
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(layoutDir, '.eject', ...file.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
}

/**
 * The message of the error an effect fails with.
 *
 * @param effect - An effect expected to fail.
 */
function failureMessage<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<string, never, R> {
  return effect.pipe(
    Effect.flip,
    Effect.map((error) => (error instanceof Error ? error.message : String(error))),
    Effect.orElseSucceed(() => 'the effect did not fail'),
  );
}

describe('diffLayout', () => {
  it.effect(
    "compares a deck's eject with the deck's class prefix",
    () =>
      inWorkspace((root) =>
        Effect.gen(function* () {
          const ejected = transformLayout(
            readEjectSource(),
            'bio',
            LIMIT_CASES['bio'] ?? [],
            'deck',
          );
          writeProvenance(
            path.join(root, 'decks', DECK, 'layouts/bio'),
            provenanceFiles(ejected, '0'),
          );
          const diff = yield* diffLayout(root, { kind: 'deck', name: DECK }, 'bio');
          expect(diff.problems).toEqual([]);
          expect(diff.provenanceEdited).toEqual([]);
          expect(diff.changed).toBe(false);
        }),
      ),
    TEST_TIMEOUT_MS,
  );

  it.effect(
    "ejects into a deck with the deck's class prefix and then finds no change",
    () =>
      inWorkspace((root) =>
        Effect.gen(function* () {
          const deck: LayoutsOwner = { kind: 'deck', name: DECK };
          yield* ejectLayouts(root, deck, { names: ['bio'], keepShared: false });
          const shared = path.join(root, 'decks', DECK, 'layouts/_shared/contact-list.css');
          expect(fs.readFileSync(shared, 'utf8')).toContain('.dck-contacts {');
          const diff = yield* diffLayout(root, deck, 'bio');
          expect(diff.changed).toBe(false);
        }),
      ),
    TEST_TIMEOUT_MS,
  );

  it.effect(
    'previews and applies disjoint edits to a renamed layout, fast-forwards files and replaces helpers',
    () =>
      inWorkspace((root) =>
        Effect.gen(function* () {
          const deck: LayoutsOwner = { kind: 'deck', name: DECK };
          yield* ejectLayouts(root, deck, { names: ['bio'], as: 'team-bio', keepShared: false });
          const dir = path.join(root, 'decks', DECK, 'layouts/team-bio');
          const shared = path.join(dir, '../_shared');
          const css = path.join(dir, 'layout.css');
          const upstream = fs.readFileSync(css, 'utf8');
          const oldCss = `/* Old kit heading */\n${upstream}`;
          const localCss = '/* Customize the footer. */\n';
          const contract = path.join(dir, 'contract.ts');
          const source = fs.readFileSync(contract, 'utf8');
          const oldContract = `/* Old contract */\n${source}`;
          const oldHelper = 'export const old = true;\n';
          const stored = yield* readProvenance(dir, dir);
          const hashes = {
            ...stored.record.files,
            'layout.css': sha256(oldCss),
            'contract.ts': sha256(oldContract),
            '_shared/old-helper.ts': sha256(oldHelper),
          };
          Reflect.deleteProperty(hashes, '_shared/contact-list.css');
          fs.unlinkSync(path.join(shared, 'contact-list.css'));
          fs.unlinkSync(path.join(dir, '.eject/_shared/contact-list.css'));
          writeProvenance(dir, {
            'layout.css': oldCss,
            'contract.ts': oldContract,
            '_shared/old-helper.ts': oldHelper,
            'eject.json': JSON.stringify({ ...stored.record, files: hashes }),
          });
          fs.writeFileSync(css, oldCss + localCss);
          fs.writeFileSync(contract, oldContract);
          fs.writeFileSync(path.join(shared, 'old-helper.ts'), oldHelper);

          const preview = yield* diffLayout(root, deck, 'team-bio', { apply: 'dry-run' });
          expect(preview.apply).toMatchObject({
            dryRun: true,
            applied: false,
            conflicts: [],
            files: expect.arrayContaining([
              { path: 'layout.css', status: 'updated' },
              { path: 'contract.ts', status: 'updated' },
              { path: '_shared/contact-list.css', status: 'added' },
              { path: '_shared/old-helper.ts', status: 'removed' },
            ]),
          });
          expect(fs.readFileSync(css, 'utf8')).toBe(oldCss + localCss);
          expect(fs.existsSync(path.join(shared, 'contact-list.css'))).toBe(false);
          expect(fs.existsSync(path.join(shared, 'old-helper.ts'))).toBe(true);
          expect(fs.readFileSync(path.join(dir, '.eject/layout.css'), 'utf8')).toBe(oldCss);

          const applied = yield* diffLayout(root, deck, 'team-bio', { apply: 'write' });
          expect(applied.apply?.applied).toBe(true);
          expect(fs.readFileSync(css, 'utf8')).toBe(upstream + localCss);
          expect(fs.readFileSync(contract, 'utf8')).toBe(source);
          expect(fs.existsSync(path.join(shared, 'contact-list.css'))).toBe(true);
          expect(fs.existsSync(path.join(shared, 'old-helper.ts'))).toBe(false);
          expect(fs.existsSync(path.join(dir, '.eject/_shared/old-helper.ts'))).toBe(false);
          const after = yield* readProvenance(dir, dir);
          expect(after.changed).toEqual([]);
          expect(after.record).toMatchObject({
            layout: 'team-bio',
            sourceLayout: 'bio',
            deckster: applied.current,
          });
          expect(after.files['layout.css']).toBe(upstream);
          expect((yield* diffLayout(root, deck, 'team-bio')).changed).toBe(false);
        }),
      ),
    TEST_TIMEOUT_MS,
  );

  it.effect(
    'exits with a conflict in JSON and writes markers without refreshing the baseline',
    () =>
      inWorkspace((root) =>
        Effect.gen(function* () {
          yield* ejectLayouts(root, BRAND, { names: ['title'], keepShared: false });
          const dir = path.join(root, 'brands', EJECT_BRAND, 'layouts/title');
          const file = path.join(dir, 'layout.css');
          const kit = fs.readFileSync(file, 'utf8');
          const newline = kit.indexOf('\n') + 1;
          const base = `/* old kit */\n${kit.slice(newline)}`;
          const ours = `/* local edit */\n${kit.slice(newline)}`;
          const stored = yield* readProvenance(dir, dir);
          const record = JSON.stringify({
            ...stored.record,
            files: { ...stored.record.files, 'layout.css': sha256(base) },
          });
          writeProvenance(dir, { 'layout.css': base, 'eject.json': record });
          fs.writeFileSync(file, ours);
          const args = ['layouts', 'diff', 'title', '--brand', EJECT_BRAND, '--apply', '--json'];
          const dryRun = yield* runCaptured([...args, '--dry-run'], { root });
          expect(dryRun.code).toBe(1);
          expect(JSON.parse(dryRun.output)).toMatchObject({
            ok: false,
            apply: { dryRun: true, applied: false, conflicts: ['layout.css'] },
          });
          expect(fs.readFileSync(file, 'utf8')).toBe(ours);

          const apply = yield* runCaptured(args, { root });
          expect(apply.code).toBe(1);
          expect(JSON.parse(apply.output)).toMatchObject({
            ok: false,
            apply: { dryRun: false, applied: false, conflicts: ['layout.css'] },
          });
          const marked = fs.readFileSync(file, 'utf8');
          expect(marked).toContain('<<<<<<< ours\n/* local edit */\n=======\n');
          expect(marked).toContain('>>>>>>> kit\n');
          expect(fs.readFileSync(path.join(dir, '.eject/eject.json'), 'utf8')).toBe(record);
          expect(fs.readFileSync(path.join(dir, '.eject/layout.css'), 'utf8')).toBe(base);
          yield* runCaptured(args, { root });
          expect(fs.readFileSync(file, 'utf8')).toBe(marked);
        }),
      ),
    TEST_TIMEOUT_MS,
  );

  it.effect(
    'refuses a record that names another layout than its folder',
    () =>
      inWorkspace((root) =>
        Effect.gen(function* () {
          const ejected = transformLayout(readEjectSource(), 'bio', LIMIT_CASES['bio'] ?? []);
          const layoutDir = path.join(root, 'brands', EJECT_BRAND, 'layouts/quote');
          writeProvenance(layoutDir, provenanceFiles(ejected, '0'));
          const message = yield* failureMessage(diffLayout(root, BRAND, 'quote'));
          expect(message).toContain('records the layout "bio", not "quote"');
        }),
      ),
    TEST_TIMEOUT_MS,
  );

  it.effect(
    'reports a folder named like an object property as not a kit layout instead of crashing',
    () =>
      inWorkspace((root) =>
        Effect.gen(function* () {
          const record = {
            layout: 'constructor',
            deckster: '0',
            files: { constructor: sha256('x\n') },
          };
          const layoutDir = path.join(root, 'brands', EJECT_BRAND, 'layouts/constructor');
          writeProvenance(layoutDir, { 'eject.json': JSON.stringify(record), constructor: 'x\n' });
          const diff = yield* diffLayout(root, BRAND, 'constructor');
          expect(diff.problems).toEqual(['"constructor" is not a layout of the kit\'s catalog.']);
          expect(diff.files).toEqual([
            expect.objectContaining({ path: 'constructor', status: 'removed' }),
          ]);
        }),
      ),
    TEST_TIMEOUT_MS,
  );

  it.effect(
    'refuses a layout folder that is a link and a layouts folder that is a link',
    () =>
      inWorkspace((root) =>
        Effect.gen(function* () {
          const ejected = transformLayout(readEjectSource(), 'bio', LIMIT_CASES['bio'] ?? []);
          const brandDir = path.join(root, 'brands', EJECT_BRAND);
          const moved = path.join(root, 'moved-bio');
          writeProvenance(moved, provenanceFiles(ejected, '0'));
          fs.mkdirSync(path.join(brandDir, 'layouts'), { recursive: true });
          fs.symlinkSync(moved, path.join(brandDir, 'layouts/bio'));
          const layoutLinked = yield* failureMessage(diffLayout(root, BRAND, 'bio'));
          expect(layoutLinked).toContain(`brands/${EJECT_BRAND}/layouts/bio is a link`);
          expect(layoutLinked).toContain('does not read layouts through a link');
          fs.rmSync(path.join(brandDir, 'layouts'), { recursive: true });
          const moreLayouts = path.join(root, 'moved-layouts');
          writeProvenance(path.join(moreLayouts, 'bio'), provenanceFiles(ejected, '0'));
          fs.symlinkSync(moreLayouts, path.join(brandDir, 'layouts'));
          const layoutsLinked = yield* failureMessage(diffLayout(root, BRAND, 'bio'));
          expect(layoutsLinked).toContain(`brands/${EJECT_BRAND}/layouts is a link`);
        }),
      ),
    TEST_TIMEOUT_MS,
  );
});
