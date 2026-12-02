import type { PlanItem } from '#plan/plan-scene.ts';
import type { PptxSlideInput } from '#pptx/deck-input.ts';
import type { BoxNode, ImageNode, SceneNode, TextNode } from '#scene/scene.ts';

/**
 * Positions closer than this many canvas pixels count as the same for chrome.
 */
const POSITION_STEP_PX = 2;

/**
 * Page numbers are compared by their centre in steps this many canvas pixels wide, so `9` and `10`
 * count as the same place however the number is aligned in its box.
 */
const PAGE_POSITION_STEP_PX = 48;

/**
 * Matches a run of digits, which the page number's text has in common with other numbers.
 */
const DIGIT_RUN = /\d+/g;

/**
 * Identifies progress bars in scenes captured before they carried chrome attributes.
 */
const PROGRESS_SELECTOR = /\.kit-chrome-progress(?![\w-])/;

/**
 * A band, logo, label or page number as drawn on a slide.
 */
export type ChromeShape = {
  /**
   * What it is.
   */
  kind: 'logo' | 'footer' | 'page' | 'text' | 'band';

  /**
   * The measured fill and rules, image, or text frame.
   */
  node: BoxNode | ImageNode | TextNode;

  /**
   * What it looks like, as a string: kind, position, size and source or text without digits and
   * color, so the same chrome on two slides compares equal.
   */
  key: string;

  /**
   * The slide it was measured on, whose captures hold its files.
   */
  slide: PptxSlideInput;
};

/**
 * The chrome a slide draws, from its grouped plan items.
 *
 * @param slide - The slide.
 * @param items - Its items after text grouping.
 * @returns The chrome items in paint order.
 */
export function chromeShapes(slide: PptxSlideInput, items: readonly PlanItem[]): ChromeShape[] {
  return items.flatMap((item): ChromeShape[] => {
    const { node } = item;
    if (item.kind !== 'native' || node.chromeItem === undefined) {
      return [];
    }

    if (node.kind === 'image' && node.chromeKind === 'logo') {
      return [{ kind: 'logo', node, key: keyOf('logo', node, node.src), slide }];
    }

    if (node.kind === 'box' && node.chromeKind === 'band') {
      const look = JSON.stringify([node.fill, node.borders]);
      return [{ kind: 'band', node, key: keyOf('band', node, look), slide }];
    }

    if (node.kind !== 'text') {
      return [];
    }

    const kind = chromeTextKind(node);
    if (kind === undefined) {
      return [];
    }

    const text = textOf(node);
    const style = node.paragraphs[0]?.lines[0]?.runs[0]?.style;
    const shown = kind === 'page' ? text.replace(DIGIT_RUN, '#') : text;
    return [{ kind, node, key: keyOf(kind, node, JSON.stringify([shown, style])), slide }];
  });
}

/**
 * Whether the node is slide-local progress, whose width varies and cannot be inherited.
 */
export function isChromeProgress(node: SceneNode): boolean {
  return node.chromeKind === 'progress' || PROGRESS_SELECTOR.test(node.selector);
}

/**
 * Maps the declared chrome kind and the reserved footer name to PowerPoint shapes.
 */
function chromeTextKind(node: TextNode): 'page' | 'footer' | 'text' | undefined {
  if (node.chromeKind === 'page') {
    return 'page';
  }

  if (node.chromeKind === 'text') {
    return node.chromeItem === 'footer' ? 'footer' : 'text';
  }

  return undefined;
}

/**
 * Whether two sets of chrome look the same.
 *
 * @param a - Chrome items.
 * @param b - Other chrome items.
 */
export function sameChrome(a: readonly ChromeShape[], b: readonly ChromeShape[]): boolean {
  /**
   * The items' keys, sorted, as one string.
   */
  const keys = (items: readonly ChromeShape[]): string =>
    items
      .map((item) => item.key)
      .sort()
      .join('\n');
  return keys(a) === keys(b);
}

/**
 * The chrome most slides of a set draw, for a slide master: the most common look, ties going to the
 * earliest slide.
 *
 * @param sets - Each slide's chrome, in order.
 */
export function commonChrome(sets: readonly (readonly ChromeShape[])[]): ChromeShape[] {
  let best: readonly ChromeShape[] = [];
  let bestCount = 0;
  for (const candidate of sets) {
    if (candidate.length === 0) {
      continue;
    }

    const count = sets.filter((other) => sameChrome(other, candidate)).length;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }

  return [...best];
}

/**
 * The chrome most slides of a set draw, counting a set with none as a look of its own: what a
 * layout draws, when its slides hide the page chrome the layout then hides too. Ties go to the
 * earliest slide.
 *
 * @param sets - Each slide's chrome, in order.
 * @returns The most common set, or an empty one for no slides.
 */
export function modalChrome(sets: readonly (readonly ChromeShape[])[]): ChromeShape[] {
  let best: readonly ChromeShape[] = [];
  let bestCount = 0;
  for (const candidate of sets) {
    const count = sets.filter((other) => sameChrome(other, candidate)).length;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }

  return [...best];
}

/**
 * The text of a frame.
 *
 * @param node - The frame.
 */
function textOf(node: TextNode): string {
  return node.paragraphs
    .map((paragraph) =>
      paragraph.lines.map((line) => line.runs.map((run) => run.text).join('')).join(' '),
    )
    .join(' ');
}

/**
 * The comparison key of a chrome item.
 *
 * @param kind - What it is.
 * @param node - Its node.
 * @param look - Its source or text and color.
 */
function keyOf(kind: string, node: SceneNode, look: string): string {
  if (kind === 'page') {
    const centre = [node.rect.x + node.rect.width / 2, node.rect.y + node.rect.height / 2];
    return `page|${node.chromeItem}|${centre.map((value) => Math.round(value / PAGE_POSITION_STEP_PX)).join(',')}|${look}`;
  }

  const box = [node.rect.x, node.rect.y, node.rect.width, node.rect.height].map((value) =>
    Math.round(value / POSITION_STEP_PX),
  );
  return `${kind}|${node.chromeItem}|${box.join(',')}|${look}`;
}
