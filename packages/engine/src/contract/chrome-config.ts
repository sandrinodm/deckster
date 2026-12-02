import { Schema } from 'effect';

/**
 * The roles a slide can play in a deck, independent of its layout.
 */
export const SLIDE_ROLES = ['cover', 'section', 'content', 'closing'] as const;

/**
 * The schema shared by layout contracts, slide frontmatter and chrome rules.
 */
export const SlideRole = Schema.Literals(SLIDE_ROLES);

/**
 * A slide's role in the deck.
 */
export type SlideRole = typeof SlideRole.Type;

/**
 * Text by slide role, with an optional fallback for roles without their own text.
 */
export const RoleTextMap = Schema.Struct({
  default: Schema.optionalKey(Schema.String),
  cover: Schema.optionalKey(Schema.String),
  section: Schema.optionalKey(Schema.String),
  content: Schema.optionalKey(Schema.String),
  closing: Schema.optionalKey(Schema.String),
});

/**
 * Text entries the deck or brand can set for individual roles.
 */
export type RoleTextMap = typeof RoleTextMap.Type;

/**
 * A string for every role or a map with per-role text.
 */
export const ChromeText = Schema.Union([Schema.String, RoleTextMap]);

/**
 * A string or role map used by brand chrome and deck overrides.
 */
export type ChromeText = typeof ChromeText.Type;

/**
 * One named deck override. An object with an `on` list can also supply replacement text.
 */
const DeckChromeItem = Schema.Union([
  Schema.Boolean,
  ChromeText,
  Schema.Struct({
    text: Schema.optionalKey(ChromeText),
    on: Schema.optionalKey(Schema.Array(SlideRole)),
  }),
]);

/**
 * Deck-wide changes to named brand chrome items and the reserved progress bar.
 */
export const DeckChromeConfig = Schema.Record(Schema.String, DeckChromeItem).check(
  Schema.makeFilter((items) => {
    for (const [name, value] of Object.entries(items)) {
      if (name === 'progress') {
        if (
          typeof value !== 'boolean' &&
          (typeof value !== 'object' || Object.keys(value).some((key) => key !== 'on'))
        ) {
          return { path: [name], issue: 'Expected a boolean or an object with an on role list' };
        }
      } else if (value === true) {
        return {
          path: [name],
          issue: 'Expected text, a role map, false or an object with text or on',
        };
      }
    }

    return undefined;
  }),
);

/**
 * Decoded overrides from a deck config.
 */
export type DeckChromeConfig = typeof DeckChromeConfig.Type;

/**
 * A slide-wide switch or a map of individual item switches and replacement text.
 */
export const SlideChrome = Schema.Union([
  Schema.Boolean,
  Schema.Record(Schema.String, Schema.Union([Schema.Boolean, Schema.String])),
]);

/**
 * A slide's decoded chrome overrides.
 */
export type SlideChrome = typeof SlideChrome.Type;

/**
 * The parts of the margin bands a layout's media can reach. A side covers its two corners, a top or
 * bottom edge covers its whole band, and center covers the middle of both bands.
 */
export type BleedSide = 'left' | 'right' | 'top' | 'bottom' | 'center';
