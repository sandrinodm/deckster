import { SlideChrome } from '@deckster/engine/chrome-config';
import { SLIDE_FRONTMATTER_HINTS } from '@deckster/engine/frontmatter';
import { Effect, Schema } from 'effect';

/**
 * The frontmatter fields and hints a layout's contract is made from, for the kit's own layouts and
 * for code layouts in a brand or a deck: `import { EyebrowField } from
 * '@deckster/kit/layout-fields'`. Inside the kit the same module is `#layout-fields.ts`.
 *
 * Contracts are loaded in plain Node, so this module and everything it imports stays free of React,
 * stylesheets and `.tsx` files. A test holds it to that. The parts a layout draws with are in
 * `@deckster/kit/layout-parts`. Removing or renaming a name is a breaking change.
 */
export {
  CONTEXT_MAX_WORDS,
  ContactItem,
  contactsHint,
  currentProblems,
  DATA_HINT,
  DataField,
  EYEBROW_HINT,
  EyebrowField,
  FOCAL_HINT,
  FocalField,
  IconNameField,
  REVEAL_HINT,
  RevealField,
  textField,
  TREATMENT_HINT,
  TreatmentField,
  treatmentProps,
  type ContactEntry,
} from '#layouts/layout-fields.ts';
export { AlignField, alignHint } from '#layouts/display-fields.ts';

/**
 * A compatible field for code layouts that declared a chrome default in their schema.
 *
 * @deprecated Set `defaultChrome` on the contract. Every slide already accepts `chrome`.
 * @param shown - The layout's default when the slide supplies no value.
 */
export function chromeField(shown: boolean): Schema.withDecodingDefaultKey<typeof SlideChrome> {
  return SlideChrome.pipe(Schema.withDecodingDefaultKey(Effect.succeed(shown)));
}

/**
 * The fix shown when a slide's chrome override is invalid.
 *
 * @deprecated The base frontmatter supplies this hint.
 */
export const CHROME_HINT = SLIDE_FRONTMATTER_HINTS.chrome;
