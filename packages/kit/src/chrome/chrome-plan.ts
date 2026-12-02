import type {
  BrandLayoutChromeTokens,
  BrandLayoutTokens,
  ChromeBandStyle,
  ChromeItem,
  ChromePosition,
  ChromeTokens,
  Role,
  TypeStep,
} from '@deckster/brand';
import type {
  BleedSide,
  ChromeText,
  DeckChromeConfig,
  SlideChrome,
  SlideRole,
} from '@deckster/engine/chrome-config';

import { CHROME_POSITIONS } from '@deckster/brand';
import { shownPageNumber, shownSlideIndexes } from '@deckster/engine/shown-slides';

export { CHROME_POSITIONS, type ChromePosition } from '@deckster/brand';

/**
 * The positions covered by a layout's declared media bleed.
 */
const BLEED_POSITIONS = {
  /**
   * Left corners along the media edge.
   */
  left: ['top-left', 'bottom-left'],

  /**
   * Right corners along the media edge.
   */
  right: ['top-right', 'bottom-right'],

  /**
   * Every position in the top band.
   */
  top: ['top-left', 'top', 'top-right'],

  /**
   * Every position in the bottom band.
   */
  bottom: ['bottom-left', 'bottom', 'bottom-right'],

  /**
   * The middle of both bands, without their corners.
   */
  center: ['top', 'bottom'],
} as const satisfies Record<BleedSide, readonly ChromePosition[]>;

/**
 * The other corner on the same band, when there is one.
 */
const MIRROR: Readonly<Partial<Record<ChromePosition, ChromePosition>>> = {
  /**
   * The corner across the top band from the left.
   */
  'top-left': 'top-right',

  /**
   * The corner across the top band from the right.
   */
  'top-right': 'top-left',

  /**
   * The corner across the bottom band from the left.
   */
  'bottom-left': 'bottom-right',

  /**
   * The corner across the bottom band from the right.
   */
  'bottom-right': 'bottom-left',
};

/**
 * The position in the opposite band that has the same horizontal alignment.
 */
const OPPOSITE: Readonly<Record<ChromePosition, ChromePosition>> = {
  /**
   * The left corner in the lower band.
   */
  'top-left': 'bottom-left',

  /**
   * The centre of the lower band.
   */
  top: 'bottom',

  /**
   * The right corner in the lower band.
   */
  'top-right': 'bottom-right',

  /**
   * The left corner in the upper band.
   */
  'bottom-left': 'top-left',

  /**
   * The centre of the upper band.
   */
  bottom: 'top',

  /**
   * The right corner in the upper band.
   */
  'bottom-right': 'top-right',
};

/**
 * The canvas and the default chrome bands, measured in canvas pixels.
 */
const CANVAS = {
  /**
   * The width of the logical slide.
   */
  width: 1920,

  /**
   * The height of the logical slide.
   */
  height: 1080,
} as const;

/**
 * How far the corner spans reach in from either edge of a band, in canvas pixels.
 */
const CORNER_WIDTH = 560;

/**
 * The default divider color and width in canvas pixels.
 */
const DEFAULT_BAND_DIVIDER = {
  /**
   * The divider follows the current surface's outline color.
   */
  color: 'border',

  /**
   * The width in canvas pixels.
   */
  width: 1,
} as const;

/**
 * The placeholders recognized by chrome text, resolved in one pass.
 */
const CHROME_PLACEHOLDERS = /\{(title|date|section|n|total)\}/gu;

/**
 * One resolved part of a page format. Only numeric substitutions carry a token marker.
 */
export type PageTextPart = {
  /**
   * Resolved text as displayed on the slide.
   */
  text: string;

  /**
   * The numeric placeholder that supplied this part, when present.
   */
  token?: 'page-number' | 'page-total';
};

/**
 * The margin bands decorated behind their visible chrome items.
 */
export const CHROME_BANDS = ['top', 'bottom'] as const;

/**
 * Which margin a band occupies.
 */
export type ChromeBand = (typeof CHROME_BANDS)[number];

/**
 * A band's paint with its divider defaults applied.
 */
export type PlannedChromeBand = {
  /**
   * The color role used to fill the band, when present.
   */
  background: Role | undefined;

  /**
   * The inner divider's color and width in canvas pixels, when enabled.
   */
  rule: { color: Role; width: number } | undefined;
};

/**
 * The logo, text or page number after the deck and slide's overrides are applied.
 */
export type PlannedChromeItem = {
  /**
   * The name declared by the brand.
   */
  name: string;

  /**
   * The kind of element to draw.
   */
  kind: ChromeItem['kind'];

  /**
   * The interpolated text or an empty string for a logo.
   */
  text: string;

  /**
   * The parts of a page item, with the numeric substitutions kept separate for export and motion.
   */
  pageParts?: readonly PageTextPart[];

  /**
   * The text's type step, defaulting to label.
   */
  type?: TypeStep;

  /**
   * The color role, defaulting to muted.
   */
  color?: Role;

  /**
   * Whether the item survives a slide-wide chrome switch.
   */
  keep: boolean;
};

/**
 * A canvas box in pixels: x, y, width and height.
 */
export type ChromeBox = readonly [number, number, number, number];

/**
 * The margins in canvas pixels that contain the header and footer bands.
 */
type ChromeMargin = {
  /**
   * The left and right inset of the slide.
   */
  x: number;

  /**
   * The height of the top and bottom bands.
   */
  y: number;
};

/**
 * What the planner needs to resolve one slide's chrome.
 */
export type ChromeInput = {
  /**
   * Named brand items and progress.
   */
  chrome: ChromeTokens;

  /**
   * Per-deck changes to the brand's chrome.
   */
  deckChrome?: DeckChromeConfig | undefined;

  /**
   * The deck title for interpolated text.
   */
  title?: string | undefined;

  /**
   * The deck date for interpolated text.
   */
  date?: string | undefined;

  /**
   * The active section title, absent before the first shown section.
   */
  section?: string | undefined;

  /**
   * The slide's resolved role, defaulting to content.
   */
  role?: SlideRole | undefined;

  /**
   * Zero-based position in the full deck.
   */
  index: number;

  /**
   * Which slides are hidden, in deck order.
   */
  hidden: readonly boolean[];

  /**
   * The slide's authored chrome and role overrides.
   */
  frontmatter: Readonly<Record<string, unknown>> & { chrome?: SlideChrome; role?: SlideRole };

  /**
   * The layout's global chrome switch, on by default.
   */
  defaultChrome?: boolean | undefined;

  /**
   * Per-item switches and page placement from a brand layout.
   */
  layoutChrome?: BrandLayoutChromeTokens | undefined;

  /**
   * Whole edges covered by the layout's media.
   */
  bleed: readonly BleedSide[];

  /**
   * Media box geometry when supplied by a brand layout.
   */
  mediaBoxes?: readonly ChromeBox[] | undefined;

  /**
   * Placed element geometry.
   */
  placedBoxes?: readonly ChromeBox[] | undefined;

  /**
   * The slide margins in canvas pixels.
   */
  margin?: ChromeMargin | undefined;

  /**
   * Whether the current surface has a usable logo.
   */
  logoAvailable?: boolean;
};

/**
 * The chrome to draw and the required items excluded by an override or collision.
 */
export type ChromePlan = {
  /**
   * Whether at least one item or the progress bar is visible.
   */
  visible: boolean;

  /**
   * Items grouped by position in brand order, with relocated items appended.
   */
  positions: Readonly<Record<ChromePosition, readonly PlannedChromeItem[]>>;

  /**
   * The band decoration for each occupied margin, when configured.
   */
  bands: Readonly<Record<ChromeBand, PlannedChromeBand | undefined>>;

  /**
   * An explicitly placed page number, with its own style and identity.
   */
  boxedPage: PlannedChromeItem | undefined;

  /**
   * The layout's page box in canvas pixels when it is used.
   */
  pageBox: ChromeBox | undefined;

  /**
   * The resolved page number, or empty when no page number is drawn.
   */
  pageText: string;

  /**
   * Whether to render the progress bar.
   */
  progressShown: boolean;

  /**
   * The fraction of the shown slide list reached, from zero to one.
   */
  progress: number;

  /**
   * Required items for which no candidate position was clear.
   */
  hiddenKeepItems: readonly string[];

  /**
   * Required items this slide explicitly turns off by name.
   */
  removedKeepItems: readonly string[];
};

/**
 * The slide facts used to track sections, in full deck order.
 */
type SectionSlide = {
  /**
   * A custom role, when the slide overrides its layout.
   */
  frontmatter?: { role?: SlideRole };

  /**
   * The resolved role or the layout role when frontmatter overrides it.
   */
  role?: SlideRole;

  /**
   * The title that the section introduces.
   */
  title?: string;

  /**
   * Whether the display title was synthesized from the file name.
   */
  titleFromId?: true;

  /**
   * Hidden slides never introduce a section.
   */
  hidden: boolean;
};

/**
 * Returns the nearest shown section title at or before a slide, or an empty string.
 */
export function currentSectionTitle(slides: readonly SectionSlide[], index: number): string {
  for (let cursor = Math.min(index, slides.length - 1); cursor >= 0; cursor -= 1) {
    const slide = slides[cursor];
    if (slide === undefined || slide.hidden || slide.titleFromId) {
      continue;
    }

    const role = slide.frontmatter?.role ?? slide.role;
    if (role === 'section' && slide.title !== undefined && slide.title.trim() !== '') {
      return slide.title;
    }
  }

  return '';
}

/**
 * Resolve brand, deck, layout and slide chrome, then yield around media and placed elements.
 */
export function planChrome(input: ChromeInput): ChromePlan {
  const shown = shownSlideIndexes(input.hidden);
  const page = shownPageNumber(input.hidden, input.index);
  const total = shown.length;
  const reached = shown.filter((slide) => slide <= input.index).length;
  const role = input.frontmatter.role ?? input.role ?? 'content';
  const skipFirst = input.chrome.legacySkipFirst === true && input.index === shown[0];
  const regular =
    typeof input.frontmatter.chrome === 'boolean'
      ? input.frontmatter.chrome
      : (input.defaultChrome ?? true);
  const boxes = [...(input.mediaBoxes ?? []), ...(input.placedBoxes ?? [])];
  const covered = new Set([
    ...input.bleed.flatMap((side): readonly ChromePosition[] => BLEED_POSITIONS[side]),
    ...boxes.flatMap((box) => positionsCoveredByBox(box, input.margin)),
  ]);
  const positions: Record<ChromePosition, PlannedChromeItem[]> = {
    'top-left': [],
    top: [],
    'top-right': [],
    'bottom-left': [],
    bottom: [],
    'bottom-right': [],
  };
  const moved: { position: ChromePosition; item: PlannedChromeItem }[] = [];
  const hiddenKeepItems: string[] = [];
  const removedKeepItems: string[] = [];
  let pageBox: ChromeBox | undefined;
  let boxedPage: PlannedChromeItem | undefined;
  let pageText = '';

  for (const [name, definition] of Object.entries(skipFirst ? {} : input.chrome.items)) {
    const override = slideOverride(input.frontmatter.chrome, name);
    const layout = layoutOverride(input.layoutChrome, name, definition.kind);
    const item = resolveItem({
      input,
      name,
      definition,
      override,
      layout,
      role,
      regular,
      page,
      total,
    });
    const removedByBlankText =
      typeof override === 'string' &&
      definition.keep === true &&
      definition.kind !== 'logo' &&
      !(definition.kind === 'page' && page === undefined) &&
      item === undefined;
    if ((override === false && definition.keep) || removedByBlankText) {
      removedKeepItems.push(name);
    }

    if (item === undefined) {
      continue;
    }

    if (
      item.kind === 'page' &&
      typeof layout === 'object' &&
      !boxes.some((box) => boxesOverlap(box, layout))
    ) {
      pageBox = layout;
      boxedPage = item;
      pageText = item.text;
      continue;
    }

    const position = candidates(definition.position, item.keep).find(
      (candidate) => !covered.has(candidate),
    );
    if (position === undefined) {
      if (item.keep) {
        hiddenKeepItems.push(name);
      }

      continue;
    }

    if (position === definition.position) {
      positions[position].push(item);
    } else {
      moved.push({ position, item });
    }

    if (item.kind === 'page') {
      pageText = item.text;
    }
  }

  for (const { position, item } of moved) {
    positions[position].push(item);
  }

  const progressShown = !skipFirst && regular && showProgress(input, role);
  return {
    visible:
      progressShown ||
      boxedPage !== undefined ||
      CHROME_POSITIONS.some((position) => positions[position].length > 0),
    positions,
    bands: {
      top: planBand(
        input.chrome.bands?.top,
        BLEED_POSITIONS.top.some((position) => positions[position].length > 0),
      ),
      bottom: planBand(
        input.chrome.bands?.bottom,
        BLEED_POSITIONS.bottom.some((position) => positions[position].length > 0),
      ),
    },
    pageBox,
    boxedPage,
    pageText,
    progressShown,
    progress: total === 0 ? 0 : reached / total,
    hiddenKeepItems,
    removedKeepItems,
  };
}

/**
 * Resolves the painted parts of an occupied margin.
 */
function planBand(
  style: ChromeBandStyle | undefined,
  occupied: boolean,
): PlannedChromeBand | undefined {
  if (style === undefined || !occupied) {
    return undefined;
  }

  const { background, rule } = style;
  if (rule === undefined || rule === false) {
    return background === undefined ? undefined : { background, rule: undefined };
  }

  const divider = rule === true ? {} : rule;
  return { background, rule: { ...DEFAULT_BAND_DIVIDER, ...divider } };
}

/**
 * The values needed to resolve one item before collision handling.
 */
type ItemInput = {
  /**
   * Deck and slide context.
   */
  input: ChromeInput;

  /**
   * The item's brand name.
   */
  name: string;

  /**
   * The brand's item settings.
   */
  definition: ChromeItem;

  /**
   * The authored value for this item.
   */
  override: boolean | string | undefined;

  /**
   * The layout's setting for the item.
   */
  layout: boolean | ChromeBox | undefined;

  /**
   * The resolved role of this slide.
   */
  role: SlideRole;

  /**
   * Whether the slide-wide settings enable regular items.
   */
  regular: boolean;

  /**
   * The current shown page, if the slide is visible.
   */
  page: number | undefined;

  /**
   * The number of shown slides in the deck.
   */
  total: number;
};

/**
 * Applies the item's visibility, role rules and text overrides.
 */
function resolveItem(context: ItemInput): PlannedChromeItem | undefined {
  const { input, definition, name, role, override, layout, regular, page, total } = context;
  if (override === false) {
    return undefined;
  }

  const deck = ownValue(input.deckChrome, name);
  const roles = typeof deck === 'object' && 'on' in deck ? deck.on : undefined;
  const keep = definition.keep ?? false;
  const explicit = override === true || typeof override === 'string';
  if (!explicit && !(roles ?? definition.on ?? [role]).includes(role)) {
    return undefined;
  }

  const layoutShows = typeof layout === 'boolean' ? layout : deck !== false;
  const shows = keep ? deck !== false : regular && layoutShows;
  if (!explicit && !shows) {
    return undefined;
  }

  if (definition.kind === 'logo') {
    return input.logoAvailable === false ? undefined : { name, kind: 'logo', text: '', keep };
  }

  if (definition.kind === 'page' && page === undefined) {
    return undefined;
  }

  const brandText = definition.kind === 'text' ? definition.text : definition.format;
  const text =
    typeof override === 'string' ? override : (deckText(deck, role) ?? roleText(brandText, role));
  const values = { title: input.title ?? '', date: input.date ?? '', section: input.section ?? '' };
  const pageParts =
    definition.kind === 'page'
      ? formatPageParts(text ?? '', { ...values, n: String(page), total: String(total) })
      : undefined;
  const resolved = pageParts?.map((part) => part.text).join('') ?? interpolate(text, values);
  if (resolved.trim() === '') {
    return undefined;
  }

  const { type, color } = definition;
  return {
    name,
    kind: definition.kind,
    text: resolved,
    keep,
    ...(pageParts === undefined ? {} : { pageParts }),
    ...(type === undefined ? {} : { type }),
    ...(color === undefined ? {} : { color }),
  };
}

/**
 * Resolves the text in a deck override, leaving absent roles to the brand's text.
 */
function deckText(
  value: DeckChromeConfig[string] | undefined,
  role: SlideRole,
): string | undefined {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value !== 'object') {
    return undefined;
  }

  if ('text' in value || 'on' in value) {
    return roleText(value.text, role);
  }

  return role in value || 'default' in value
    ? roleText(value as Exclude<ChromeText, string>, role)
    : undefined;
}

/**
 * Resolves a chrome string or a role map.
 */
function roleText(value: ChromeText | undefined, role: SlideRole): string | undefined {
  return typeof value === 'string' ? value : (value?.[role] ?? value?.default);
}

/**
 * Replaces supported placeholders without interpreting tokens inside substituted values.
 */
function interpolate(text: string | undefined, values: Readonly<Record<string, string>>): string {
  return (text ?? '').replace(CHROME_PLACEHOLDERS, (token, key: string) => values[key] ?? token);
}

/**
 * Resolves the text between numeric placeholders without reinterpreting substituted values.
 */
function formatPageParts(format: string, values: Readonly<Record<string, string>>): PageTextPart[] {
  const parts: PageTextPart[] = [];
  let start = 0;
  for (const match of format.matchAll(CHROME_PLACEHOLDERS)) {
    const key = match[1];
    if (key !== 'n' && key !== 'total') {
      continue;
    }

    if (start < match.index) {
      parts.push({ text: interpolate(format.slice(start, match.index), values) });
    }

    parts.push({ text: values[key] ?? '', token: key === 'n' ? 'page-number' : 'page-total' });
    start = match.index + match[0].length;
  }

  if (start < format.length) {
    parts.push({ text: interpolate(format.slice(start), values) });
  }

  return parts;
}

/**
 * Reads named overrides without consulting inherited object fields.
 */
function ownValue<Value>(
  record: Readonly<Record<string, Value>> | undefined,
  name: string,
): Value | undefined {
  return record !== undefined && Object.hasOwn(record, name) ? record[name] : undefined;
}

/**
 * Reads a slide's override for one named item.
 */
function slideOverride(
  chrome: SlideChrome | undefined,
  name: string,
): boolean | string | undefined {
  return typeof chrome === 'object' ? ownValue(chrome, name) : undefined;
}

/**
 * Supports legacy brand layouts that used pageNumber for the page item.
 */
function layoutOverride(
  chrome: BrandLayoutChromeTokens | undefined,
  name: string,
  kind: ChromeItem['kind'],
): boolean | ChromeBox | undefined {
  const value = ownValue(chrome, name);
  return kind === 'page' ? (value ?? ownValue(chrome, 'pageNumber')) : value;
}

/**
 * Resolves the progress bar's switch and role rule.
 */
function showProgress(input: ChromeInput, role: SlideRole): boolean {
  const { progress } = input.chrome;
  const deck = input.deckChrome?.['progress'];
  const roles = typeof deck === 'object' && 'on' in deck ? deck.on : progress.on;
  const deckShows = typeof deck === 'boolean' ? deck : progress.show;
  const layoutShows = input.layoutChrome?.['progress'];
  const show = typeof layoutShows === 'boolean' ? layoutShows : deckShows;
  return show && (roles?.includes(role) ?? true);
}

/**
 * Orders the requested position, its mirror, then the original alignment in the opposite band.
 */
function candidates(position: ChromePosition, keep: boolean): readonly ChromePosition[] {
  const mirror = MIRROR[position];
  const sameBand = mirror === undefined ? [position] : [position, mirror];
  return keep ? [...sameBand, OPPOSITE[position]] : sameBand;
}

/**
 * Finds all chrome positions covered by a positive-area box. The centre spans the area between the
 * corners, so centre chrome can also yield to placed elements.
 */
export function positionsCoveredByBox(
  box: ChromeBox,
  margin?: ChromeMargin,
): readonly ChromePosition[] {
  const { width, height } = CANVAS;
  const band = margin?.y ?? 72;
  const centre = width - 2 * CORNER_WIDTH;
  const spans: Readonly<Record<ChromePosition, ChromeBox>> = {
    'top-left': [0, 0, CORNER_WIDTH, band],
    top: [CORNER_WIDTH, 0, centre, band],
    'top-right': [width - CORNER_WIDTH, 0, CORNER_WIDTH, band],
    'bottom-left': [0, height - band, CORNER_WIDTH, band],
    bottom: [CORNER_WIDTH, height - band, centre, band],
    'bottom-right': [width - CORNER_WIDTH, height - band, CORNER_WIDTH, band],
  };
  return CHROME_POSITIONS.filter((position) => boxesOverlap(box, spans[position]));
}

/**
 * Returns the canvas boxes of media regions whose slots the slide fills.
 */
export function filledMediaBoxes(
  regions: BrandLayoutTokens['regions'],
  slots: readonly string[],
): ChromeBox[] {
  const filled = new Set(slots);
  return regions
    .filter(({ kind, bind }) => kind === 'media' && 'slot' in bind && filled.has(bind.slot))
    .map(({ box }) => box);
}

/**
 * Determines whether two canvas rectangles intersect with positive area.
 */
function boxesOverlap(
  [x, y, width, height]: ChromeBox,
  [left, top, across, down]: ChromeBox,
): boolean {
  return (
    width > 0 &&
    height > 0 &&
    across > 0 &&
    down > 0 &&
    x < left + across &&
    left < x + width &&
    y < top + down &&
    top < y + height
  );
}

/**
 * Formats a page number using its current value and total of shown slides.
 */
export function formatPageNumber(format: string, number: number, total: number): string {
  return interpolate(format, { n: String(number), total: String(total) });
}
