import type { ChromeTokens } from '@deckster/brand';
import type { DeckConfig } from '@deckster/engine/config';

import { describe, expect, it } from 'vite-plus/test';

import { resolveDocumentMetadata } from '#export/document-metadata.ts';

/**
 * Config shared by the tests before document overrides.
 */
const DECK: DeckConfig = { title: 'Review', slides: ['cover'] };

/**
 * The sample tenant's label mapping.
 */
const LABEL = {
  id: '00000000-0000-0000-0000-000000000001',
  siteId: '00000000-0000-0000-0000-000000000002',
};

/**
 * The active brand's classification item and mapping.
 */
const CHROME: ChromeTokens = {
  items: { classification: { kind: 'text', position: 'bottom', text: 'Internal' } },
  progress: { show: false, edge: 'top', thickness: 1 },
  sensitivityLabels: {
    Internal: LABEL,
    Confidential: { ...LABEL, name: 'Board confidential' },
    confidential: { ...LABEL, name: 'Lowercase exact match', method: 'Privileged' },
  },
};

describe('resolveDocumentMetadata', () => {
  it('falls back to the brand classification and defaults the label name and method', () => {
    expect(resolveDocumentMetadata(DECK, CHROME)).toEqual({
      classification: 'Internal',
      sensitivityLabel: { ...LABEL, name: 'Internal', method: 'Standard' },
    });
  });

  it('matches only default deck text and falls back to case-insensitive keys', () => {
    const config = {
      ...DECK,
      chrome: { classification: { default: 'INTERNAL', cover: 'Public' } },
    };
    expect(resolveDocumentMetadata(config, CHROME)).toEqual({
      classification: 'INTERNAL',
      sensitivityLabel: { ...LABEL, name: 'Internal', method: 'Standard' },
    });
  });

  it('expands deck-wide placeholders once before looking up a label', () => {
    const chrome: ChromeTokens = {
      ...CHROME,
      items: {
        classification: { kind: 'text', position: 'bottom', text: ' {title} · {date} ' },
      },
      sensitivityLabels: { 'Board {date} · Q4': LABEL },
    };
    const config = { ...DECK, title: 'Board {date}', date: 'Q4' };
    expect(resolveDocumentMetadata(config, chrome)).toEqual({
      classification: 'Board {date} · Q4',
      sensitivityLabel: { ...LABEL, name: 'Board {date} · Q4', method: 'Standard' },
    });
    expect(
      resolveDocumentMetadata(
        { ...DECK, title: 'Internal', chrome: { classification: '{title} {date}' } },
        CHROME,
      ),
    ).toEqual({
      classification: 'Internal',
      sensitivityLabel: { ...LABEL, name: 'Internal', method: 'Standard' },
    });
  });

  it('keeps explicit metadata classification placeholders literal', () => {
    const config = { ...DECK, title: 'Internal', metadata: { classification: '{title}' } };
    expect(resolveDocumentMetadata(config, CHROME)).toEqual({ classification: '{title}' });
  });

  it('matches Unicode case expansions while preferring the exact label key', () => {
    const chrome: ChromeTokens = {
      ...CHROME,
      sensitivityLabels: {
        'Vertraulich – Großkunden': LABEL,
        'Vertraulich – Grosskunden': { ...LABEL, name: 'Exact spelling' },
      },
    };
    const folded = resolveDocumentMetadata(
      { ...DECK, metadata: { classification: 'VERTRAULICH – GROSSKUNDEN' } },
      chrome,
    );
    const exact = resolveDocumentMetadata(
      { ...DECK, metadata: { classification: 'Vertraulich – Grosskunden' } },
      chrome,
    );
    expect(folded.sensitivityLabel?.name).toBe('Vertraulich – Großkunden');
    expect(exact.sensitivityLabel?.name).toBe('Exact spelling');
  });

  it('prefers explicit classification and exact label keys', () => {
    const config = {
      ...DECK,
      chrome: { classification: 'Internal' },
      metadata: { classification: 'confidential', author: 'A. Reviewer', keywords: ['board'] },
    };
    expect(resolveDocumentMetadata(config, CHROME)).toEqual({
      ...config.metadata,
      sensitivityLabel: { ...LABEL, name: 'Lowercase exact match', method: 'Privileged' },
    });
  });

  it('exports a direct label after an empty classification clears the default', () => {
    const config = {
      ...DECK,
      metadata: { classification: '', sensitivityLabel: { ...LABEL, name: 'Manual label' } },
    };
    expect(resolveDocumentMetadata(config, CHROME)).toEqual({
      sensitivityLabel: { ...LABEL, name: 'Manual label', method: 'Standard' },
    });
  });

  it('uses wrapped default text and leaves unmapped classifications in place', () => {
    const config = {
      ...DECK,
      chrome: { classification: { text: { default: 'Public' }, on: ['content'] } },
    } as const;
    expect(resolveDocumentMetadata(config, CHROME)).toEqual({ classification: 'Public' });
    expect(resolveDocumentMetadata(DECK, { ...CHROME, items: {} })).toEqual({});
  });

  it('clears the brand classification and label when deck chrome disables classification', () => {
    const disabled = { ...DECK, chrome: { classification: false } } as const;
    expect(resolveDocumentMetadata(disabled, CHROME)).toEqual({});

    const overridden = {
      ...disabled,
      metadata: { classification: 'Confidential' },
    };
    expect(resolveDocumentMetadata(overridden, CHROME)).toEqual({
      classification: 'Confidential',
      sensitivityLabel: { ...LABEL, name: 'Board confidential', method: 'Standard' },
    });
  });
});
