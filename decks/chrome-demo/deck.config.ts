import { defineDeck } from '@deckster/engine/config';

/**
 * Demonstrates Nocturne's page chrome and document metadata with sample tenant IDs.
 */
export default defineDeck({
  title: 'Board review',
  brand: 'nocturne',
  date: 'Q4 2026',
  chrome: {
    classification: { default: 'Confidential', cover: 'Confidential · board only' },
    footer: '{date} {section}',
  },
  metadata: {
    author: 'Board secretariat',
    subject: 'Fourth-quarter operating review',
    keywords: ['board', 'operating review'],
    sensitivityLabel: {
      id: '00000000-0000-0000-0000-000000000001',
      siteId: '00000000-0000-0000-0000-000000000002',
    },
  },
  slides: ['cover', 'review', 'draft', 'appendix', 'next-quarter', 'backup', 'delivery'],
});
