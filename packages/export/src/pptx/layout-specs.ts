import type { BrandLayoutTokens } from '@deckster/brand';
import type {
  AnyLayoutContract,
  PptxLayoutType,
  PptxPlaceholder,
  PptxPlaceholderKind,
  PptxPlaceholderSource,
  SlideRole,
} from '@deckster/engine/layout';

import type { ExportMode } from '#plan/plan-scene.ts';
import type { PptxDeckInput, PptxSlideInput } from '#pptx/deck-input.ts';
import type { LayoutArt } from '#pptx/layout-art.ts';
import type { FontResolver, TextContext, TextDefaults } from '#pptx/text-xml.ts';
import type { SurfaceTheme } from '#pptx/theme.ts';
import type { SceneRect, TextNode } from '#scene/scene.ts';

import { groupText } from '#plan/group-text.ts';
import {
  chromeShapes,
  commonChrome,
  modalChrome,
  sameChrome,
  type ChromeShape,
} from '#pptx/chrome.ts';
import { OFF_SLIDE_GAP_PX, OFF_SLIDE_HEIGHT_PX, type PlaceholderRef } from '#pptx/frame-xml.ts';
import { brandLayoutOf, layoutSource } from '#pptx/layout-art.ts';
import { layoutFrame, textDefaults } from '#pptx/text-xml.ts';
import { CANVAS_HEIGHT_PX, CANVAS_WIDTH_PX } from '#units.ts';

/**
 * The layout slides fall back to when their layout has no contract.
 */
export const FALLBACK_LAYOUT = 'default';

/**
 * The number of lines a title's box is tall: a title may wrap onto a second line.
 */
const TITLE_LINES = 2;

/**
 * A placeholder from a layout contract with its PowerPoint reference.
 */
type LayoutPlaceholder = PptxPlaceholder & {
  /**
   * Its type and index.
   */
  ref: PlaceholderRef;
};

/**
 * The slide layout types every slide master offers, so a slide inserted in PowerPoint can start
 * from a title, a section, a title and content, two contents or a title only, even when the deck
 * uses none of them on that surface.
 */
const BASIC_TYPES: readonly PptxLayoutType[] = [
  'title',
  'section',
  'content',
  'two-content',
  'title-only',
];

/**
 * The placeholder index of the slide number on every master and layout.
 */
export const SLIDE_NUMBER_IDX = 12;

/**
 * The placeholder type each kind but the title is written with.
 */
const PLACEHOLDER_TYPES: Readonly<
  Record<Exclude<PptxPlaceholderKind, 'title'>, PlaceholderRef['type']>
> = {
  /**
   * The subtitle.
   */
  subtitle: 'subTitle',

  /**
   * The body.
   */
  body: 'body',

  /**
   * The picture.
   */
  picture: 'pic',
};

/**
 * A placeholder on a layout: what it holds, where it sits and the text style its runs inherit.
 */
export type PlaceholderSpec = LayoutPlaceholder & {
  /**
   * Where it sits.
   */
  rect: SceneRect;

  /**
   * Its first level's text style, from the slide it was measured on, or `null` for the master's.
   */
  defaults: TextDefaults | null;
};

/**
 * Where the slide number goes on a master or layout and how it is set.
 */
export type SlideNumberSpec = {
  /**
   * Where it sits.
   */
  rect: SceneRect;

  /**
   * Its text style.
   */
  defaults: TextDefaults | null;

  /**
   * The chrome text it was measured from.
   */
  shape: ChromeShape;
};

/**
 * One layout under a master: its name, PowerPoint type, placeholders, its art and its chrome when
 * it differs from the master's.
 */
export type LayoutSpec = {
  /**
   * The deck layout's name, which slides refer to it by.
   */
  name: string;

  /**
   * The role of the slides sharing this layout part.
   */
  role: SlideRole;

  /**
   * The name the PowerPoint layout shows: the label of a brand layout that has one, else `null` for
   * the deck layout's name.
   */
  label: string | null;

  /**
   * The art the layout part draws once, or `null` when it has none (kit layouts, and brand layouts
   * with no art of their own for the surface).
   */
  art: LayoutArt | null;

  /**
   * The PowerPoint layout type.
   */
  type: PptxLayoutType;

  /**
   * The placeholders with their boxes and styles, in order.
   */
  placeholders: PlaceholderSpec[];

  /**
   * The layout's own chrome, or `null` when it shows the master's.
   */
  chrome: ChromeShape[] | null;

  /**
   * The slide number placeholder, or `null` for none.
   */
  slideNumber: SlideNumberSpec | null;

  /**
   * Whether a slide of the deck uses the layout on this master.
   */
  used: boolean;
};

/**
 * One slide master: its surface, its chrome and its layouts.
 */
export type MasterSpec = {
  /**
   * The surface.
   */
  surface: string;

  /**
   * The surface's theme.
   */
  theme: SurfaceTheme;

  /**
   * Chrome shared by the default looks of the roles on this surface.
   */
  chrome: ChromeShape[];

  /**
   * The slide number placeholder, or `null` when the surface's slides show none.
   */
  slideNumber: SlideNumberSpec | null;

  /**
   * The layouts: those the surface's slides use, then the basic set.
   */
  layouts: LayoutSpec[];
};

/**
 * What layout specs need besides the deck.
 */
export type SpecContext = {
  /**
   * The themes of every surface, `default` first.
   */
  themes: readonly SurfaceTheme[];

  /**
   * Picks fonts for text styles.
   */
  font: FontResolver | undefined;
};

/**
 * The slide masters to write: one per surface the slides use (the default surface when there are no
 * slides), each with shared chrome and its layouts: one per deck layout its slides use, then one of
 * each basic type the deck has a layout for. A layout's placeholders sit where the first slide of
 * that layout (on that surface, else on any) drew them, with that text's style for runs to inherit;
 * a layout whose slides draw other chrome than the master (a photo bleeding to a corner moves the
 * logo) has its own.
 *
 * @param input - The deck.
 * @param context - The themes and fonts.
 */
export function masterSpecs(
  input: Pick<PptxDeckInput, 'layouts' | 'slides' | 'brand'> & { mode?: ExportMode },
  context: SpecContext,
): MasterSpec[] {
  const contracts = withFallback(input.layouts);
  const surfaces = [...new Set(input.slides.map((slide) => slide.scene.surface))];
  const used = context.themes.filter(
    (theme, index) => surfaces.includes(theme.surface) || (surfaces.length === 0 && index === 0),
  );
  const themes = used.length === 0 ? context.themes.slice(0, 1) : used;
  return themes.map((theme) => {
    const onSurface = input.slides.filter((slide) => slide.scene.surface === theme.surface);
    const observed = chromeByRole(contracts, onSurface);
    const defaults = new Map([...observed].map(([role, sets]) => [role, modalChrome(sets)]));
    const chrome = masterChrome(observed, [...defaults.values()]);
    const slideNumber = slideNumberSpec(chrome, theme, context);
    const groups = layoutGroups(contracts, onSurface);
    const layouts = groups.map(({ contract, role, slides }) =>
      layoutSpec(input, contract, theme, chrome, context, {
        role,
        slides,
        roleChrome: defaults.get(role) ?? [],
      }),
    );
    return { surface: theme.surface, theme, chrome, slideNumber, layouts };
  });
}

/**
 * Collects the chrome each role draws, in deck order so the first look wins a tie.
 */
function chromeByRole(
  contracts: readonly AnyLayoutContract[],
  slides: readonly PptxSlideInput[],
): Map<SlideRole, ChromeShape[][]> {
  const looks = new Map<SlideRole, ChromeShape[][]>();
  for (const slide of slides) {
    const name = layoutName(contracts, slide.scene.layout);
    const contract = contracts.find((candidate) => candidate.name === name);
    const role = slideRole(slide, contract);
    const sets = looks.get(role) ?? [];
    sets.push(slideChrome(slide));
    looks.set(role, sets);
  }

  return looks;
}

/**
 * On a multi-role master, only shapes shared by every role's default belong on the master. A
 * single-role master can still share its usual visible chrome between layouts.
 */
function masterChrome(
  observed: ReadonlyMap<SlideRole, ChromeShape[][]>,
  defaults: readonly ChromeShape[][],
): ChromeShape[] {
  if (observed.size < 2) {
    return commonChrome(observed.values().next().value ?? []);
  }

  const [first = [], ...others] = defaults;
  return first.filter((item) => others.every((look) => look.some(({ key }) => key === item.key)));
}

/**
 * A set of slides sharing a deck layout and role on one master.
 */
type LayoutGroup = {
  /**
   * The layout contract for the group.
   */
  contract: AnyLayoutContract;

  /**
   * The role that controls the chrome.
   */
  role: SlideRole;

  /**
   * The exported slides using the layout and role.
   */
  slides: PptxSlideInput[];
};

/**
 * Groups each surface's slides by layout and role, then adds layouts for the unused basic types.
 */
function layoutGroups(
  contracts: readonly AnyLayoutContract[],
  slides: readonly PptxSlideInput[],
): LayoutGroup[] {
  const groups = new Map<string, LayoutGroup>();
  for (const slide of slides) {
    const name = layoutName(contracts, slide.scene.layout);
    const contract = contracts.find((candidate) => candidate.name === name);
    if (contract === undefined) {
      continue;
    }

    const role = slideRole(slide, contract);
    const key = `${name}:${role}`;
    const group = groups.get(key) ?? { contract, role, slides: [] };
    group.slides.push(slide);
    groups.set(key, group);
  }

  const used = new Set([...groups.values()].map(({ contract }) => contract.name));
  const basics = BASIC_TYPES.flatMap((type) => {
    const contract = contracts.find((candidate) => candidate.pptx?.type === type);
    return contract === undefined || used.has(contract.name)
      ? []
      : [{ contract, role: contract.role ?? 'content', slides: [] } satisfies LayoutGroup];
  });
  return [...groups.values(), ...basics];
}

/**
 * Uses the captured slide role, falling back to the contract for scenes built by hand.
 */
export function slideRole(
  slide: PptxSlideInput,
  contract: AnyLayoutContract | undefined,
): SlideRole {
  return slide.scene.role ?? contract?.role ?? 'content';
}

/**
 * The deck's layout contracts with the fallback layout added when none has its name.
 *
 * @param contracts - The contracts.
 */
function withFallback(contracts: readonly AnyLayoutContract[]): AnyLayoutContract[] {
  return contracts.some((contract) => contract.name === FALLBACK_LAYOUT)
    ? [...contracts]
    : [...contracts, { name: FALLBACK_LAYOUT } as AnyLayoutContract];
}

/**
 * The layout a slide uses: its own when it has a contract, else the fallback.
 *
 * @param contracts - The contracts.
 * @param name - The slide's layout.
 */
export function layoutName(contracts: readonly AnyLayoutContract[], name: string): string {
  return contracts.some((contract) => contract.name === name) ? name : FALLBACK_LAYOUT;
}

/**
 * A slide's chrome, from its grouped items.
 *
 * @param slide - The slide.
 */
export function slideChrome(slide: PptxSlideInput): ChromeShape[] {
  return chromeShapes(slide, groupText(slide.plan.items));
}

/**
 * One layout under a master.
 *
 * @param input - The deck.
 * @param contract - The layout contract.
 * @param theme - The master's theme.
 * @param masterChrome - The master's chrome.
 * @param context - The fonts.
 * @param group - The role and slides that share this part.
 */
function layoutSpec(
  input: Pick<PptxDeckInput, 'slides' | 'brand'> & { mode?: ExportMode },
  contract: AnyLayoutContract,
  theme: SurfaceTheme,
  masterChrome: readonly ChromeShape[],
  context: SpecContext,
  group: Pick<LayoutGroup, 'role' | 'slides'> & { roleChrome: ChromeShape[] },
): LayoutSpec {
  const { role, slides } = group;
  const brand = contract.replaces === true ? { ...input.brand, layouts: [] } : input.brand;
  const { art, chrome: capturedChrome } = layoutSource(slides, brand, input.mode);
  const chrome = capturedChrome ?? group.roleChrome;
  // The master's shapes sit under a layout's art, so a layout with art draws its chrome itself.
  const drawsChrome = art !== null || !sameChrome(chrome, masterChrome);
  const ownChrome = drawsChrome ? chrome : null;
  const slideNumber = ownChrome === null ? null : slideNumberSpec(ownChrome, theme, context);
  const brandLayout = brandLayoutOf(brand, contract.name);
  const baseLabel = brandLayout?.label ?? null;
  const label =
    role === (contract.role ?? 'content') ? baseLabel : `${baseLabel ?? contract.name} (${role})`;
  const mapping = contract.pptx;
  if (mapping === undefined) {
    return {
      name: contract.name,
      role,
      label,
      art,
      type: 'blank',
      placeholders: [],
      chrome: ownChrome,
      slideNumber,
      used: slides.length > 0,
    };
  }

  const placeholders = layoutPlaceholders(mapping.type, mapping.placeholders).map((placeholder) =>
    placeholderSpec(input, contract, placeholder, theme, context, brandLayout),
  );
  return {
    name: contract.name,
    role,
    label,
    art,
    type: mapping.type,
    placeholders,
    chrome: ownChrome,
    slideNumber,
    used: slides.length > 0,
  };
}

/**
 * One placeholder of a layout: its box and text style, from the first slide that drew its text, or
 * from the brand's default place when no slide did. A slide on another surface sets the text in the
 * master's default color.
 *
 * @param input - The deck.
 * @param contract - The layout contract.
 * @param placeholder - The placeholder's mapping and reference on the layout.
 * @param theme - The master's theme.
 * @param context - The fonts.
 * @param brandLayout - The brand layout the contract comes from, whose boxes place the placeholder.
 */
function placeholderSpec(
  input: Pick<PptxDeckInput, 'slides' | 'brand'>,
  contract: AnyLayoutContract,
  placeholder: LayoutPlaceholder,
  theme: SurfaceTheme,
  context: SpecContext,
  brandLayout: BrandLayoutTokens | undefined,
): PlaceholderSpec {
  const measured = measuredFrame(input, contract, placeholder.from, theme);
  const offSlide = 'field' in placeholder.from;
  const textContext = specTextContext(theme, input, context);
  const layout = measured === null ? null : layoutFrame(measured.frame.paragraphs);
  const defaults = layout === null ? null : textDefaults(layout, textContext);
  return {
    ...placeholder,
    rect:
      (brandLayout === undefined ? null : brandRect(brandLayout, placeholder)) ??
      layout?.rect ??
      defaultRect(input, placeholder.kind, offSlide),
    defaults:
      defaults === null || measured?.sameSurface === true
        ? defaults
        : { ...defaults, color: `#${theme.colors.dk1}` },
  };
}

/**
 * Where a brand layout puts a placeholder: the title's box, the box of the region bound to its slot
 * (a media region for a picture, a text region otherwise) or to its field.
 *
 * @param layout - The brand layout.
 * @param placeholder - The placeholder's mapping in the layout's contract.
 * @returns The box in canvas pixels, or `null` when the layout has no such region.
 */
function brandRect(layout: BrandLayoutTokens, placeholder: PptxPlaceholder): SceneRect | null {
  const box = brandBox(layout, placeholder);
  if (box === undefined) {
    return null;
  }

  const [x, y, width, height] = box;
  return { x, y, width, height };
}

/**
 * The box a brand layout gives a placeholder.
 *
 * @param layout - The brand layout.
 * @param placeholder - The placeholder's mapping.
 */
function brandBox(
  layout: BrandLayoutTokens,
  placeholder: PptxPlaceholder,
): BrandLayoutTokens['regions'][number]['box'] | undefined {
  if (placeholder.kind === 'title') {
    return layout.title === false ? undefined : layout.title.box;
  }

  const { from } = placeholder;
  const wantsMedia = placeholder.kind === 'picture';
  const region = layout.regions.find((candidate) => {
    if ('slot' in from) {
      return 'slot' in candidate.bind && candidate.bind.slot === from.slot
        ? (candidate.kind === 'media') === wantsMedia
        : false;
    }

    return (
      'selector' in from &&
      'field' in candidate.bind &&
      from.selector === `[data-region="field:${candidate.bind.field}"]`
    );
  });
  return region?.box;
}

/**
 * The text context layout specs measure styles with.
 *
 * @param theme - The master's theme.
 * @param input - The deck, for the brand's families.
 * @param context - The fonts.
 */
function specTextContext(
  theme: SurfaceTheme,
  input: Pick<PptxDeckInput, 'brand'>,
  context: SpecContext,
): TextContext {
  const families = {
    major: input.brand.typography.families.display.family,
    minor: input.brand.typography.families.body.family,
  };
  return {
    theme,
    families,
    link: () => null,
    slideNumber: null,
    ...(context.font === undefined ? {} : { font: context.font }),
  };
}

/**
 * The slide number placeholder of a set of chrome: where its page number sits and its style.
 *
 * @param chrome - The chrome.
 * @param theme - The master's theme.
 * @param context - The fonts.
 */
function slideNumberSpec(
  chrome: readonly ChromeShape[],
  theme: SurfaceTheme,
  context: SpecContext,
): SlideNumberSpec | null {
  const page = chrome.find((shape) => shape.kind === 'page');
  if (page === undefined || page.node.kind !== 'text') {
    return null;
  }

  const layout = layoutFrame(page.node.paragraphs);
  const brand = {
    major: theme.fonts.major,
    minor: theme.fonts.minor,
  };
  const defaults = textDefaults(layout, {
    theme,
    families: brand,
    link: () => null,
    slideNumber: null,
    ...(context.font === undefined ? {} : { font: context.font }),
  });
  return { rect: layout.rect, defaults, shape: page };
}

/**
 * The frame the first slide of a layout drew a placeholder's text in, preferring a slide on the
 * master's surface.
 *
 * @param input - The deck.
 * @param contract - The layout contract.
 * @param source - Where the placeholder's text is on the slide.
 * @param theme - The master's theme.
 */
function measuredFrame(
  input: Pick<PptxDeckInput, 'slides'>,
  contract: AnyLayoutContract,
  source: PptxPlaceholderSource,
  theme: SurfaceTheme,
): { frame: TextNode; sameSurface: boolean } | null {
  if ('field' in source) {
    return null;
  }

  const slides = input.slides.filter((slide) => slide.scene.layout === contract.name);
  const ordered = [
    ...slides.filter((slide) => slide.scene.surface === theme.surface),
    ...slides.filter((slide) => slide.scene.surface !== theme.surface),
  ];
  for (const slide of ordered) {
    const frames = groupText(slide.plan.items).flatMap((item) =>
      item.kind === 'native' && item.node.kind === 'text' ? [item.node] : [],
    );
    const frame = frames.find((candidate) => matchesSource(candidate, source));
    if (frame !== undefined) {
      return { frame, sameSurface: slide.scene.surface === theme.surface };
    }
  }

  return null;
}

/**
 * Whether a text frame holds a placeholder source's text.
 *
 * @param frame - The frame.
 * @param source - The source.
 */
export function matchesSource(frame: TextNode, source: PptxPlaceholderSource): boolean {
  if ('slot' in source) {
    return frame.slot === source.slot && frame.matches.length === 0;
  }

  return 'selector' in source && frame.matches.includes(source.selector);
}

/**
 * Assigns each placeholder a reference. Title placeholders use their type, and every other
 * placeholder gets a distinct index in the order of the layout's mapping.
 *
 * @param type - The layout type.
 * @param placeholders - The placeholders the layout maps, in order.
 * @returns The mappings with their assigned references.
 */
export function layoutPlaceholders(
  type: PptxLayoutType,
  placeholders: readonly PptxPlaceholder[],
): LayoutPlaceholder[] {
  let idx = 1;
  return placeholders.map((placeholder) => {
    if (placeholder.kind === 'title') {
      const ref: PlaceholderRef = {
        type: type === 'title' ? 'ctrTitle' : 'title',
        idx: undefined,
      };
      return { ...placeholder, ref };
    }

    const ref = { type: PLACEHOLDER_TYPES[placeholder.kind], idx };
    idx += 1;
    return { ...placeholder, ref };
  });
}

/**
 * A placeholder's box when no slide shows where it goes: the title on the brand's top margin, the
 * body below it, and a title the layout does not draw just above the slide.
 *
 * @param input - The deck.
 * @param kind - The placeholder kind.
 * @param offSlide - Whether the text comes from a field the layout does not draw.
 */
export function defaultRect(
  input: Pick<PptxDeckInput, 'brand'>,
  kind: PptxPlaceholderKind,
  offSlide: boolean,
): SceneRect {
  const { margin } = input.brand.spacing;
  const width = CANVAS_WIDTH_PX - 2 * margin.x;
  if (offSlide) {
    return {
      x: 0,
      y: -(OFF_SLIDE_HEIGHT_PX + OFF_SLIDE_GAP_PX),
      width: CANVAS_WIDTH_PX,
      height: OFF_SLIDE_HEIGHT_PX,
    };
  }

  const headline = input.brand.typography.scale.headline;
  const titleHeight = headline.size * headline.lineHeight * TITLE_LINES;
  if (kind === 'title') {
    return { x: margin.x, y: margin.y, width, height: titleHeight };
  }

  const top = margin.y + titleHeight + input.brand.spacing.scale.lg;
  return { x: margin.x, y: top, width, height: CANVAS_HEIGHT_PX - margin.y - top };
}
