import type { AnyLayoutContract } from '@deckster/engine/layout';
import type { MdxPlugins } from '@deckster/engine/mdx';

import { SLIDE_META_EXPORT, type SlideKind, type SlideMeta } from '@deckster/engine/manifest';
import { BODY_SLOT, slotTag } from '@deckster/engine/slots';
import { Effect, Predicate } from 'effect';

import type { CatalogLayout, LayoutCatalogIndex } from '#layouts/load-layout-catalog.ts';

import {
  invalidExports,
  invalidSlots,
  tryDeckBuild,
  type DeckBuildError,
  type FileRef,
} from '#errors.ts';
import { layoutChromeDefault } from '#layouts/check-contract.ts';
import { withBrandLayoutFallback, type BrandFallback } from '#slides/brand-layout-fallback.ts';
import { checkChrome } from '#slides/check-chrome.ts';
import { checkSurface, withLayoutSurface, type SlideBrand } from '#slides/check-surface.ts';
import { compileMdx, type MdxWarning } from '#slides/compile-mdx.ts';
import { readMdxFrontmatter, validateFrontmatter } from '#slides/frontmatter.ts';
import {
  checkLocalLayout,
  checkOwnLayout,
  type SlideLocalLayouts,
} from '#slides/local-layout-check.ts';
import { replaceSpan, type SpanReplacement } from '#slides/replace-span.ts';
import { checkSlotUsage } from '#slides/slot-usage.ts';
import { readTsxMeta, type SourceSpan } from '#slides/tsx-meta.ts';

/**
 * A slide file to compile.
 */
export type SlideSource = FileRef & {
  /**
   * The slide id: the file name without its extension.
   */
  id: string;

  /**
   * The slide's source code.
   */
  code: string;

  /**
   * Every layout the deck can use; the slide's frontmatter and slots are checked against the one it
   * names.
   */
  layouts: LayoutCatalogIndex;

  /**
   * The deck's brand; when given, a `surface:` the brand lacks fails the build.
   */
  brand?: SlideBrand;

  /**
   * Where to look for another brand's layout the catalog lacks; when given, such a slide renders
   * with that layout's kit fallback instead of failing the build.
   */
  fallback?: BrandFallback;

  /**
   * The code layouts of the deck and its brand; when given, a slide on one that cannot be used
   * fails with that layout's problem.
   */
  local?: SlideLocalLayouts | undefined;

  /**
   * The plugins the deck's MDX extensions add to the compile.
   */
  mdx?: MdxPlugins;

  /**
   * Called with each warning a plugin reports while the slide compiles.
   */
  onWarning?: (message: string, warning: MdxWarning) => void;
};

/**
 * A slide that passed the build's checks: its module code without the `slideMeta` export, and that
 * export's value.
 */
type CheckedSlide = {
  /**
   * The compiled MDX, or the TSX source as written.
   */
  code: string;

  /**
   * The validated frontmatter, the title, the notes and the filled slots.
   */
  meta: SlideMeta;

  /**
   * The slide's `layout` value as written in a TSX source and the kit layout it renders with
   * instead, when the layout came from another brand; `undefined` otherwise.
   */
  swap?: { span: SourceSpan; layout: string };
};

/**
 * Compiles an MDX slide for its layout and appends its `slideMeta` export (validated frontmatter,
 * title, notes, filled slots).
 *
 * @param slide - The slide file and its source.
 * @param development - Emit development JSX with source locations.
 * @returns JavaScript for the slide module.
 * @throws DeckBuildError in the error channel, for invalid frontmatter (an unknown layout, fields
 *   the layout does not have, a surface the brand lacks), MDX that does not compile, exports the
 *   build does not accept, or slots the layout does not have or needs.
 */
export const transformMdxSlide = Effect.fn('transformMdxSlide')(function* (
  slide: SlideSource,
  development: boolean,
): Effect.fn.Return<string, DeckBuildError> {
  const { code, meta } = yield* compileMdxSlide(slide, development);
  return `${code}\n${slideMetaExport(meta)}`;
});

/**
 * The `slideMeta` the build gives a slide, read the way `transformMdxSlide` and `transformTsxSlide`
 * read it: the validated frontmatter with defaults applied (so `frontmatter.layout` is the layout
 * the slide renders with), the title (the frontmatter `title`, else the first heading outside
 * `<Notes>`, an MDX heading after the deck's MDX extensions ran, else the slide id), the notes and
 * the filled slots.
 *
 * @param slide - The slide file, its source and its kind.
 * @returns The slide's `slideMeta`.
 * @throws DeckBuildError in the error channel for anything that fails the slide's build.
 */
export const readSlideMeta = Effect.fn('readSlideMeta')(function* (
  slide: SlideSource & { kind: SlideKind },
): Effect.fn.Return<SlideMeta, DeckBuildError> {
  const { meta } =
    slide.kind === 'mdx' ? yield* compileMdxSlide(slide, false) : yield* readTsxSlide(slide);
  return meta;
});

/**
 * Compiles an MDX file under `slides/` that the deck does not list, such as a partial a slide
 * imports, as plain MDX: no frontmatter, layout or `slideMeta`.
 *
 * @param slide - The file and its source.
 * @param development - Emit development JSX with source locations.
 * @returns JavaScript whose default export renders the MDX.
 * @throws DeckBuildError in the error channel for MDX that does not compile.
 */
export const transformMdxPartial = Effect.fn('transformMdxPartial')(function* (
  slide: FileRef & { code: string } & Pick<SlideSource, 'mdx' | 'onWarning'>,
  development: boolean,
): Effect.fn.Return<string, DeckBuildError> {
  const compiled = yield* compileMdx(slide.code, slide, {
    development,
    ...extensionOptions(slide),
  });
  return compiled.code;
});

/**
 * Validates a TSX slide's frontmatter export and slot exports, and appends its `slideMeta` export.
 * The TSX itself is left for the React plugin to compile.
 *
 * @param slide - The slide file and its source.
 * @returns The TSX source with the `slideMeta` export appended.
 * @throws DeckBuildError in the error channel, for a non-literal or invalid frontmatter export, a
 *   surface the brand lacks, a missing default export, a reserved or unreadable export, or slot
 *   exports the layout does not have or needs.
 */
export const transformTsxSlide = Effect.fn('transformTsxSlide')(function* (
  slide: SlideSource,
): Effect.fn.Return<string, DeckBuildError> {
  const { code } = yield* transformTsxSlideMapped(slide);
  return code;
});

/**
 * {@link transformTsxSlide} with the source map of the one change it can make to the source: when
 * the slide's layout belongs to another brand, the `layout` value in its frontmatter export is
 * rewritten to the kit layout it falls back to, so the served or built module never names the other
 * brand's layout.
 *
 * @param slide - The slide file and its source.
 * @returns The TSX source with the `slideMeta` export appended, and a source map when the source
 *   was rewritten.
 * @throws DeckBuildError in the error channel, as {@link transformTsxSlide} does.
 */
export const transformTsxSlideMapped = Effect.fn('transformTsxSlideMapped')(function* (
  slide: SlideSource,
): Effect.fn.Return<{ code: string; map: SpanReplacement['map'] | null }, DeckBuildError> {
  const { code, meta, swap } = yield* readTsxSlide(slide);
  if (swap === undefined) {
    return { code: `${code}\n${slideMetaExport(meta)}`, map: null };
  }

  const rewritten = replaceSpan(code, swap.span, JSON.stringify(swap.layout), slide.file);
  return { code: `${rewritten.code}\n${slideMetaExport(meta)}`, map: rewritten.map };
});

/**
 * Compiles an MDX slide for its layout and reads its `slideMeta`, as `transformMdxSlide` does.
 *
 * @param slide - The slide file and its source.
 * @param development - Emit development JSX with source locations.
 */
const compileMdxSlide = Effect.fn('compileMdxSlide')(function* (
  slide: SlideSource,
  development: boolean,
): Effect.fn.Return<CheckedSlide, DeckBuildError> {
  const { data, body } = yield* readMdxFrontmatter(slide.code, slide);
  yield* checkOwnLayout(data, slide, slide);
  const swapped = yield* withBrandLayoutFallback(data, slide.layouts, slide.fallback, slide);
  yield* checkLocalLayout(swapped, slide.layouts, slide, slide);
  const validated = yield* validateFrontmatter(swapped, slide.layouts, slide);
  const { layout } = validated;
  yield* checkSurface(validated.frontmatter, slide.brand, slide);
  yield* checkChrome(validated.frontmatter.chrome, slide.brand, slide, 'slide');
  const frontmatter = withLayoutSurface(
    validated.frontmatter,
    layout.contract.surface,
    slide.brand,
  );
  const compiled = yield* compileMdx(body, slide, {
    development,
    frontmatter,
    slotTags: slotTagsOf(layout.contract),
    ...(slide.brand === undefined ? {} : { brand: slide.brand }),
    ...extensionOptions(slide),
  });
  if (compiled.exportProblems.length > 0) {
    return yield* invalidExports(slide, compiled.exportProblems);
  }

  const usage = {
    kind: 'mdx',
    candidates: compiled.candidates,
    hasBody: compiled.hasBody,
  } as const;
  const { slots, problems } = checkSlotUsage(usage, layout, slide.layouts);
  if (problems.length > 0) {
    return yield* invalidSlots(slide, problems);
  }

  const title = frontmatter.title ?? compiled.heading;
  const chrome = layoutMeta(frontmatter, layout);
  const meta: SlideMeta = {
    ...chrome,
    frontmatter,
    title: title ?? slide.id,
    ...(chrome.role === 'section' && title === undefined ? { titleFromId: true } : {}),
    notes: compiled.notes,
    slots,
    ...(compiled.placed.length === 0 ? {} : { placed: compiled.placed }),
  };
  return { code: compiled.code, meta };
});

/**
 * Reads and checks a TSX slide's `slideMeta`, as `transformTsxSlide` does; the code is the source.
 *
 * @param slide - The slide file and its source.
 */
const readTsxSlide = Effect.fn('readTsxSlide')(function* (
  slide: SlideSource,
): Effect.fn.Return<CheckedSlide, DeckBuildError> {
  const meta = yield* tryDeckBuild(() => readTsxMeta(slide.code, slide));
  yield* checkOwnLayout(meta.frontmatter, slide, slide);
  const swapped = yield* withBrandLayoutFallback(
    meta.frontmatter,
    slide.layouts,
    slide.fallback,
    slide,
  );
  yield* checkLocalLayout(swapped, slide.layouts, slide, slide);
  const validated = yield* validateFrontmatter(swapped, slide.layouts, slide);
  const { layout } = validated;
  yield* checkSurface(validated.frontmatter, slide.brand, slide);
  yield* checkChrome(validated.frontmatter.chrome, slide.brand, slide, 'slide');
  const frontmatter = withLayoutSurface(
    validated.frontmatter,
    layout.contract.surface,
    slide.brand,
  );
  const usage = { kind: 'tsx', candidates: meta.candidates, hasBody: true } as const;
  const { slots, problems } = checkSlotUsage(usage, layout, slide.layouts);
  if (problems.length > 0) {
    return yield* invalidSlots(slide, problems);
  }

  const title = frontmatter.title ?? meta.heading;
  const chrome = layoutMeta(frontmatter, layout);
  const layoutChanged = layout.contract.name !== namedLayout(meta.frontmatter);
  const swap =
    layoutChanged && meta.layoutSpan !== undefined
      ? { span: meta.layoutSpan, layout: layout.contract.name }
      : undefined;
  return {
    code: slide.code,
    meta: {
      ...chrome,
      frontmatter,
      title: title ?? slide.id,
      ...(chrome.role === 'section' && title === undefined ? { titleFromId: true } : {}),
      notes: meta.notes,
      slots,
    },
    ...(swap === undefined ? {} : { swap }),
  };
});

/**
 * Records layout chrome defaults while keeping authored frontmatter intact.
 */
function layoutMeta(
  frontmatter: SlideMeta['frontmatter'],
  { contract, legacyPersonRole }: CatalogLayout,
): Pick<SlideMeta, 'role' | 'defaultChrome' | 'legacyPersonRole'> {
  const role = frontmatter.role ?? contract.role;
  const defaultChrome = layoutChromeDefault(contract);
  return {
    ...(role === undefined ? {} : { role }),
    ...(defaultChrome === undefined ? {} : { defaultChrome }),
    ...(legacyPersonRole === undefined ? {} : { legacyPersonRole }),
  };
}

/**
 * The layout name a frontmatter literal gives, or the default layout's absence as `undefined`.
 *
 * @param frontmatter - The parsed frontmatter.
 */
function namedLayout(frontmatter: unknown): string | undefined {
  const name = Predicate.isObject(frontmatter) ? frontmatter.layout : undefined;
  return typeof name === 'string' ? name : undefined;
}

/**
 * The compile options a slide's MDX extensions contribute; left out when it has none.
 *
 * @param slide - The slide file.
 */
function extensionOptions(slide: Pick<SlideSource, 'mdx' | 'onWarning'>): {
  extensions?: MdxPlugins;
  onWarning?: (message: string, warning: MdxWarning) => void;
} {
  return {
    ...(slide.mdx === undefined ? {} : { extensions: slide.mdx }),
    ...(slide.onWarning === undefined ? {} : { onWarning: slide.onWarning }),
  };
}

/**
 * The tags of a contract's named slots, mapped to their slot names.
 *
 * @param contract - The layout's contract.
 */
function slotTagsOf(contract: AnyLayoutContract): Map<string, string> {
  const slots = Object.keys(contract.slots).filter((slot) => slot !== BODY_SLOT);
  return new Map(slots.map((slot) => [slotTag(slot), slot]));
}

/**
 * The `slideMeta` export appended to every slide module.
 *
 * @param meta - The validated frontmatter, the title, the notes and the filled slots.
 */
function slideMetaExport(meta: SlideMeta): string {
  return `export const ${SLIDE_META_EXPORT} = ${JSON.stringify(meta)};\n`;
}
