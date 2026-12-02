import { ChromeText, SlideRole } from '@deckster/engine/chrome-config';
import { SensitivityLabelSpec } from '@deckster/engine/document-metadata';
import { TRANSITION_KINDS } from '@deckster/engine/frontmatter';
import { Schema } from 'effect';

import { ROLE_NAMES } from '#schema/color-schema.ts';
import { Corner, KebabName, Pixels } from '#schema/primitives.ts';
import { TYPE_STEPS } from '#schema/typography-schema.ts';

/**
 * The placeholder for the slide number, which every page number format must contain.
 */
export const PAGE_NUMBER_PLACEHOLDER = '{n}';

/**
 * The placeholder for the slide count, which a page number format may contain.
 */
export const PAGE_TOTAL_PLACEHOLDER = '{total}';

/**
 * Longest slide transition allowed; longer ones make the presenter wait.
 */
export const MAX_DURATION_MS = 3000;

/**
 * How far an easing curve's y control points may reach beyond 0 and 1.
 */
export const MAX_BEZIER_Y = 5;

/**
 * Slide transitions the engine knows how to run, and the type of one. The engine owns the list, so
 * a brand's default and a slide's `transition:` frontmatter accept the same kinds.
 */
export { TRANSITION_KINDS, type TransitionKind } from '@deckster/engine/frontmatter';

/**
 * Bézier control-point x values must stay in 0..1 for the curve to be a function of time.
 */
const BezierX = Schema.Finite.check(
  Schema.isBetween(
    { minimum: 0, maximum: 1 },
    { message: 'Expected an x control point from 0 to 1' },
  ),
);

/**
 * `[x1, y1, x2, y2]`, as in CSS `cubic-bezier()`.
 */
/**
 * A y control point of an easing curve, which may overshoot 0 and 1 for a bounce.
 */
const BezierY = Schema.Finite.check(
  Schema.isBetween(
    { minimum: -MAX_BEZIER_Y, maximum: MAX_BEZIER_Y },
    { message: `Expected a y control point from -${MAX_BEZIER_Y} to ${MAX_BEZIER_Y}` },
  ),
);

/**
 * A cubic Bézier curve `[x1, y1, x2, y2]`, as CSS `cubic-bezier()` takes it.
 */
const Easing = Schema.Tuple([BezierX, BezierY, BezierX, BezierY]);

/**
 * A duration in milliseconds, up to {@link MAX_DURATION_MS}.
 */
const Duration = Schema.Finite.check(
  Schema.isBetween(
    { minimum: 0, maximum: MAX_DURATION_MS },
    { message: `Expected a duration in milliseconds from 0 to ${MAX_DURATION_MS}` },
  ),
);

/**
 * The name of an easing curve, as the transition and the easing table refer to it.
 */
const EasingName = KebabName('easing name', 'standard');

/**
 * The name of a duration, as the transition and the duration table refer to it.
 */
const DurationName = KebabName('duration name', 'base');

/**
 * The `motion` section: named easing curves and durations, and the default slide transition, which
 * names one of each.
 */
export const BrandMotion = Schema.Struct({
  easings: Schema.Record(EasingName, Easing),
  durations: Schema.Record(DurationName, Duration),
  transition: Schema.Struct({
    kind: Schema.Literals(TRANSITION_KINDS),
    duration: DurationName,
    easing: EasingName,
  }),
});

/**
 * The positions available to chrome, in top and bottom band order.
 */
export const CHROME_POSITIONS = [
  'top-left',
  'top',
  'top-right',
  'bottom-left',
  'bottom',
  'bottom-right',
] as const;

/**
 * An anchored position in either of the slide's margin bands.
 */
export type ChromePosition = (typeof CHROME_POSITIONS)[number];

/**
 * A format with a placeholder for the current page number.
 */
const PageFormat = Schema.String.check(
  Schema.makeFilter((format: string) => format.includes(PAGE_NUMBER_PLACEHOLDER), {
    message: `Expected a format containing ${PAGE_NUMBER_PLACEHOLDER}, such as "{n} / {total}"`,
  }),
);

/**
 * The fields shared by all chrome items.
 */
const itemFields = {
  /**
   * The anchor in the slide margin band.
   */
  position: Schema.Literals(CHROME_POSITIONS),

  /**
   * The allowed slide roles, with all roles allowed when omitted.
   */
  on: Schema.optionalKey(Schema.Array(SlideRole)),

  /**
   * Whether chrome survives a slide-wide switch.
   */
  keep: Schema.optionalKey(Schema.Boolean),
};

/**
 * The style fields shared by text and page number items.
 */
const textFields = {
  /**
   * The text item's optional brand type step.
   */
  type: Schema.optionalKey(Schema.Literals(TYPE_STEPS)),

  /**
   * The text item's optional brand color role.
   */
  color: Schema.optionalKey(Schema.Literals(ROLE_NAMES)),
};

/**
 * A named item uses the surface's logo, a formatted page number or authored text.
 */
const ChromeItem = Schema.Union([
  Schema.Struct({ ...itemFields, kind: Schema.Literal('logo') }),
  Schema.Struct({ ...itemFields, ...textFields, kind: Schema.Literal('page'), format: PageFormat }),
  Schema.Struct({ ...itemFields, ...textFields, kind: Schema.Literal('text'), text: ChromeText }),
]);

/**
 * The normalized definition of a named item.
 */
export type ChromeItem = typeof ChromeItem.Type;

/**
 * Limits the number of items by kind to keep the two margin bands usable.
 */
const MAX_CHROME_ITEMS = {
  /**
   * The maximum number of marks.
   */
  logo: 1,

  /**
   * The maximum number of page counters.
   */
  page: 1,

  /**
   * The maximum number of text labels.
   */
  text: 4,
} as const;

/**
 * The progress bar's placement and default switch.
 */
const progressFields = {
  /**
   * Whether the progress bar is on by default.
   */
  show: Schema.Boolean,

  /**
   * The slide edge the bar follows.
   */
  edge: Schema.Literals(['top', 'bottom']),

  /**
   * The thickness in canvas pixels.
   */
  thickness: Pixels,
};

/**
 * The maximum width of an inner band divider in canvas pixels.
 */
const MAX_BAND_RULE_PX = 8;

/**
 * A fill and inner divider for an occupied chrome margin.
 */
const ChromeBandStyle = Schema.Struct({
  background: Schema.optionalKey(Schema.Literals(ROLE_NAMES)),
  rule: Schema.optionalKey(
    Schema.Union([
      Schema.Boolean,
      Schema.Struct({
        color: Schema.optionalKey(Schema.Literals(ROLE_NAMES)),
        width: Schema.optionalKey(
          Pixels.check(Schema.isBetween({ minimum: 1, maximum: MAX_BAND_RULE_PX })),
        ),
      }),
    ]),
  ),
});

/**
 * A band's authored background and divider styles.
 */
export type ChromeBandStyle = typeof ChromeBandStyle.Type;

/**
 * The brand's named chrome items, bands, progress bar and export labels.
 */
export const BrandChrome = Schema.Struct({
  items: Schema.Record(KebabName('chrome item name', 'classification'), ChromeItem).check(
    Schema.makeFilter((items) => {
      if (Object.hasOwn(items, 'progress')) {
        return 'The name "progress" is reserved for the progress bar';
      }

      const counts = { logo: 0, page: 0, text: 0 };
      for (const [name, { kind }] of Object.entries(items)) {
        const limit = MAX_CHROME_ITEMS[kind];
        counts[kind] += 1;
        if (counts[kind] > limit) {
          return {
            path: [name],
            issue: `Expected at most ${limit} chrome items of kind "${kind}"`,
          };
        }
      }

      return undefined;
    }),
  ),
  progress: Schema.Struct({ ...progressFields, on: itemFields.on }),
  bands: Schema.optionalKey(
    Schema.Struct({
      top: Schema.optionalKey(ChromeBandStyle),
      bottom: Schema.optionalKey(ChromeBandStyle),
    }),
  ),
  sensitivityLabels: Schema.optionalKey(Schema.Record(Schema.NonEmptyString, SensitivityLabelSpec)),
});

/**
 * The normalized chrome settings shared with the runtime.
 */
export type BrandChrome = typeof BrandChrome.Type;

/**
 * Chrome on brands written before named items. The decoder needs the brand's logo corner too.
 */
export const LegacyBrandChrome = Schema.Struct({
  pageNumber: Schema.Struct({ show: Schema.Boolean, format: PageFormat, corner: Corner }),
  footer: Schema.Struct({ show: Schema.Boolean, text: Schema.String, corner: Corner }),
  progress: Schema.Struct(progressFields),
  logo: Schema.Struct({ show: Schema.Boolean }),
  skipFirst: Schema.Boolean,
});
