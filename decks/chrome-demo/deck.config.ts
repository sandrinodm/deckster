import { defineDeck } from '@deckster/engine/config';

/**
 * A deck that sets Nocturne's classification and footer for this audience.
 */
export default defineDeck({
  title: 'Board review',
  brand: 'nocturne',
  date: 'Q4 2026',
  chrome: {
    classification: { default: 'Confidential', cover: 'Confidential · board only' },
    footer: '{date}',
  },
  slides: ['cover', 'review', 'draft', 'appendix'],
});
