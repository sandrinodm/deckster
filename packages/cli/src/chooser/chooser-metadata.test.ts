import { findDeck } from '@deckster/vite-plugin';
import { NodeFileSystem } from '@effect/platform-node';
import { expect, layer } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import path from 'node:path';

import { fakeDeckLayer } from '#browser/fake-deck.fixture.ts';
import { readChooserCard } from '#chooser/chooser-server.ts';
import { makeCoverPreviews } from '#chooser/cover-previews.ts';
import { previewFingerprint } from '#chooser/preview-fingerprint.ts';

/**
 * Creates a discoverable deck with a config and no slides directory.
 *
 * @param config - The default export of the deck config.
 */
const writeDeck = Effect.fn('writeDeck')(function* (config: string) {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: 'chooser-metadata-' });
  const dir = path.join(root, 'decks', 'talk');
  yield* fs.makeDirectory(dir, { recursive: true });
  yield* fs.writeFileString(path.join(dir, 'deck.config.ts'), `export default ${config};`);
  return { root, deck: yield* findDeck(root, 'talk') };
});

/**
 * A valid config whose brand and title differ from the chooser defaults.
 */
const CONFIG = "{ title: 'Opening talk', brand: 'example', slides: ['opening'] }";

layer(NodeFileSystem.layer)('chooser metadata', (it) => {
  it.effect('uses the configured title even when the listed slide is missing', () =>
    Effect.gen(function* () {
      const { root, deck } = yield* writeDeck(CONFIG);
      expect(yield* readChooserCard(root, deck)).toEqual({ id: 'talk', title: 'Opening talk' });
    }),
  );

  it.effect('uses the folder name when the config cannot be read', () =>
    Effect.gen(function* () {
      const { root, deck } = yield* writeDeck('null');
      expect(yield* readChooserCard(root, deck)).toEqual({ id: 'talk', title: 'talk' });
    }),
  );

  it.effect('serves a cached cover for the configured brand without loading slides', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { root, deck } = yield* writeDeck(CONFIG);
      const key = yield* Effect.promise(() => previewFingerprint(root, deck, 'example'));
      const folder = path.join(root, '.deck', 'chooser', 'previews', deck.id);
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      yield* fs.makeDirectory(folder, { recursive: true });
      yield* fs.writeFile(path.join(folder, `${key}.png`), png);
      const readCover = yield* makeCoverPreviews({ workspaceRoot: root, brand: undefined });
      const cover = yield* readCover(deck);
      expect([...(cover ?? [])]).toEqual([...png]);
    }).pipe(Effect.provide(fakeDeckLayer({ slides: [] }))),
  );
});
