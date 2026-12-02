import { Result, Schema } from 'effect';
import { describe, expect, it } from 'vite-plus/test';

import { DeckConfig } from '#contract/deck-config.ts';

/**
 * Decodes the example settings through the same deck schema used by the build.
 */
const deck = { title: 'Board review', slides: ['cover'] };

/**
 * Rejects misspelled keys and malformed options inside the overrides.
 */
const decode = Schema.decodeUnknownResult(DeckConfig, { errors: 'all', onExcessProperty: 'error' });

describe('deck chrome config', () => {
  it('accepts a date, role text, visibility overrides, and a progress role list', () => {
    const config = {
      ...deck,
      date: 'Q4 2026',
      chrome: {
        footer: '{title} · {date}',
        classification: { default: 'Confidential', cover: 'Board only' },
        page: false,
        progress: { on: ['content'] },
      },
    };
    expect(decode(config)).toEqual(Result.succeed(config));
  });

  it('rejects item true, progress text, empty dates and invalid role names', () => {
    for (const fields of [
      { chrome: { footer: true } },
      { chrome: { progress: 'Always' } },
      { chrome: { progress: { text: 'Always' } } },
      { chrome: { classification: { on: ['appendix'] } } },
      { date: '' },
    ]) {
      expect(Result.isFailure(decode({ ...deck, ...fields })), JSON.stringify(fields)).toBe(true);
    }
  });
});
