import type { ViteDevServer } from 'vite';

import { holdCode, isCodeHeld } from '@deckster/brand/node';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

import { deckLocation } from '#decks/deck-paths.ts';
import { trackHeldLoads } from '#held-loads.ts';
import { isHotLayoutEdit, watchDeckLayouts } from '#layouts/watch-layouts.ts';

const LAYOUTS = path.join('/workspace', 'brands', 'acme', 'layouts');

describe('accepted deck layout contracts', () => {
  it('reloads with contract execution enabled as soon as the agent hold ends', () => {
    const dir = '/workspace/decks/talk';
    const contract = path.join(dir, 'layouts/story/contract.ts');
    const seen: boolean[] = [];
    const httpServer = new EventEmitter();
    const server = {
      httpServer,
      watcher: Object.assign(new EventEmitter(), { add: () => undefined }),
      environments: {
        client: {
          moduleGraph: { invalidateAll: () => undefined },
          hot: { send: () => seen.push(isCodeHeld(contract)) },
        },
      },
    } as unknown as ViteDevServer;
    watchDeckLayouts(server, {
      deck: deckLocation('/workspace', 'talk'),
      heldLoads: trackHeldLoads(),
      isUnregistered: () => false,
      onChange: () => undefined,
    });
    const hold = holdCode([dir]);
    try {
      expect(isCodeHeld(contract)).toBe(true);
      expect(seen).toEqual([]);
      hold.release([contract]);
      expect(seen).toEqual([false]);
    } finally {
      hold.release();
      httpServer.emit('close');
    }
  });

  it('discloses automatic Node execution with dev server permissions in the trust guide', () => {
    const guide = readFileSync(new URL('../../../../docs/agent.md', import.meta.url), 'utf8');
    const trust = guide.split('## Trust model')[1]?.split('\n## ')[0];
    expect(trust).toMatch(
      /accepted deck layout contracts run automatically in Node\s+with\s+the dev server's permissions/u,
    );
    expect(trust).toContain('before you review the changes in the panel');
  });
});

describe('isHotLayoutEdit', () => {
  it('is true for an edited component or stylesheet inside a layout folder or _shared', () => {
    for (const file of ['kpi-wall/layout.tsx', 'kpi-wall/layout.css', '_shared/card.tsx']) {
      expect(isHotLayoutEdit(LAYOUTS, 'change', path.join(LAYOUTS, file))).toBe(true);
    }
  });

  it('is false for a contract, limits or helper, which change what slides are checked against', () => {
    for (const file of ['kpi-wall/contract.ts', 'kpi-wall/limits.ts', '_shared/fields.ts']) {
      expect(isHotLayoutEdit(LAYOUTS, 'change', path.join(LAYOUTS, file))).toBe(false);
    }
  });

  it('is false for a file added or removed, which may add or remove a layout', () => {
    const file = path.join(LAYOUTS, 'kpi-wall', 'layout.tsx');
    expect(isHotLayoutEdit(LAYOUTS, 'add', file)).toBe(false);
    expect(isHotLayoutEdit(LAYOUTS, 'unlink', file)).toBe(false);
  });

  it('is false for files at the top of layouts/ and outside it', () => {
    expect(isHotLayoutEdit(LAYOUTS, 'change', path.join(LAYOUTS, 'art.css'))).toBe(false);
    expect(isHotLayoutEdit(LAYOUTS, 'change', '/workspace/brands/acme/brand.css')).toBe(false);
    expect(isHotLayoutEdit(LAYOUTS, 'change', '/workspace/brands/other/layouts/a/layout.tsx')).toBe(
      false,
    );
  });

  it('is false for a component of a layout that is not registered, so its name is checked again', () => {
    const component = path.join(LAYOUTS, 'kpi-wall', 'layout.tsx');
    /**
     * Whether a component belongs to a layout that is not registered.
     *
     * @param file - An absolute path.
     */
    const isUnregistered = (file: string) => file === component;
    expect(isHotLayoutEdit(LAYOUTS, 'change', component, isUnregistered)).toBe(false);
    expect(
      isHotLayoutEdit(
        LAYOUTS,
        'change',
        path.join(LAYOUTS, 'kpi-wall', 'layout.css'),
        isUnregistered,
      ),
    ).toBe(true);
    expect(
      isHotLayoutEdit(LAYOUTS, 'change', path.join(LAYOUTS, 'other', 'layout.tsx'), isUnregistered),
    ).toBe(true);
  });
});
