import type { SpacingTokens } from '@deckster/brand';
import type { PlacedZone } from '@deckster/engine/manifest';

import {
  currentSectionTitle,
  filledMediaBoxes,
  planChrome,
  positionsCoveredByBox,
} from '@deckster/kit/chrome-plan';
import {
  nearestPlaceSuggestion,
  PLACED_MAX_COUNT,
  PLACED_MAX_SAFE_AREA_RATIO,
  PLACED_MAX_WORDS_PER_ELEMENT,
  PLACED_MAX_WORDS_PER_SLIDE,
  PLACED_ZONES,
  zoneRect,
} from '@deckster/kit/place-resolve';
import { layoutChromeDefault } from '@deckster/vite-plugin';

import type {
  Box,
  ElementSnapshot,
  RuleViolation,
  SlideRule,
  SlideRuleInput,
  StepSnapshot,
} from '#lint/types.ts';

import { MIN_VISIBLE_OPACITY, OVERFLOW_TOLERANCE_PX } from '#lint/limits.ts';
import { describeElement } from '#lint/rules/describe.ts';
import { ancestorsOf, glyphBands, overlapOf, visibleTextElements } from '#lint/rules/elements.ts';

/**
 * The `data-*` attribute (without its prefix) marking a placed element root (`place`, `shape` or
 * `text`).
 */
const PLACED_ATTRIBUTE = 'placed';

/**
 * The `data-*` attribute (without its prefix) recording the zone a placed element was resolved in.
 */
const PLACED_ZONE_ATTRIBUTE = 'placed-zone';

/**
 * The `data-*` attribute (without its prefix) recording the placement mode (`place`, `grid` or
 * `box`).
 */
const PLACED_MODE_ATTRIBUTE = 'placed-mode';

/**
 * The `data-*` attribute (without its prefix) recording the placement specification string.
 */
const PLACED_SPEC_ATTRIBUTE = 'placed-spec';

/**
 * The `data-*` attribute (without its prefix) holding the optional author-supplied element name.
 */
const PLACED_NAME_ATTRIBUTE = 'placed-name';

/**
 * Multiplier turning a ratio into a whole percentage for messages.
 */
const PERCENT = 100;

/**
 * Pattern splitting text into whitespace-separated words.
 */
const WHITESPACE_PATTERN = /\s+/u;

/**
 * How far a box extends past each edge of a boundary, in canvas pixels; negative when inside.
 */
type EdgeOverhang = {
  /**
   * Past the left edge.
   */
  left: number;

  /**
   * Past the top edge.
   */
  top: number;

  /**
   * Past the right edge.
   */
  right: number;

  /**
   * Past the bottom edge.
   */
  bottom: number;
};

/**
 * A placed element whose bounding box leaves the 1920x1080 canvas or its declared zone (`safe`,
 * `header`, `footer` or `canvas`). Covers empty `<Shape>` elements, which decoration checks skip.
 */
export const placedOffCanvasRule: SlideRule = {
  /**
   * The rule id shown in findings.
   */
  id: 'placed-off-canvas',

  /**
   * A slide rule.
   */
  kind: 'slide',

  /**
   * What is visible changes with the step.
   */
  scope: 'step',

  /**
   * Placed content extending off the canvas or outside its zone fails the deck.
   */
  severity: 'error',

  /**
   * The sentence `deckster lint --help` lists for the rule.
   */
  description: 'A placed element extends outside its declared zone or the 1920x1080 canvas.',

  /**
   * Reports every visible placed element whose box leaves the canvas or its zone.
   */
  check: ({ snapshot, brand }) => {
    const canvasBox: Box = {
      x: 0,
      y: 0,
      width: snapshot.canvas.width,
      height: snapshot.canvas.height,
    };
    const violations: RuleViolation[] = [];
    for (const element of placedElements(snapshot)) {
      const canvasSides = overhangPast(element.rect, canvasBox);
      const outsideCanvas = exceedingEdges(canvasSides);
      if (outsideCanvas.length > 0) {
        violations.push({
          message:
            `${describePlaced(element)} extends past the canvas: ` +
            `${formatOverhang(canvasSides, outsideCanvas)}.`,
          fix: 'Move or shrink the placed element so it stays inside the 1920x1080 canvas.',
          selector: element.selector,
        });
        continue;
      }

      const zone = placedZoneOf(element);
      if (zone === 'canvas') {
        continue;
      }

      const bounds = zoneBox(zone, brand.tokens.spacing);
      const zoneSides = overhangPast(element.rect, bounds);
      const outsideZone = exceedingEdges(zoneSides);
      if (outsideZone.length > 0) {
        violations.push({
          message:
            `${describePlaced(element)} extends outside the ${zone} zone: ` +
            `${formatOverhang(zoneSides, outsideZone)}.`,
          fix:
            'Move or shrink the placed element so it fits inside its zone, or set `zone="canvas"` ' +
            'if it should bleed to the slide edge.',
          selector: element.selector,
        });
      }
    }

    return violations;
  },
};

/**
 * A placed element (`<Shape>`, `<Text>` or `<Place>`) whose bounding box intersects the glyphs of
 * slide text outside placed elements.
 */
export const placedCoversTextRule: SlideRule = {
  /**
   * The rule id shown in findings.
   */
  id: 'placed-covers-text',

  /**
   * A slide rule.
   */
  kind: 'slide',

  /**
   * What is visible changes with the step.
   */
  scope: 'step',

  /**
   * Covering slide text makes it unreadable and fails the deck.
   */
  severity: 'error',

  /**
   * The sentence `deckster lint --help` lists for the rule.
   */
  description: 'A placed element covers slide text outside placed elements.',

  /**
   * Reports every visible placed element whose box overlaps a non-placed text element's glyph
   * bands.
   */
  check: ({ snapshot }) => {
    const placed = placedElements(snapshot);
    if (placed.length === 0) {
      return [];
    }

    const roots = allPlacedRootIndexes(snapshot);
    const slotTexts = visibleTextElements(snapshot).filter(
      (element) => !isInsidePlaced(element, snapshot, roots),
    );
    const violations: RuleViolation[] = [];
    for (const item of placed) {
      const covered = slotTexts.find((textEl) =>
        glyphBands(textEl).some((band) => {
          const overlap = overlapOf(item.rect, band);
          return overlap.width > OVERFLOW_TOLERANCE_PX && overlap.height > OVERFLOW_TOLERANCE_PX;
        }),
      );
      if (covered !== undefined) {
        violations.push({
          message: `${describePlaced(item)} covers slide text ${describeElement(covered)}.`,
          fix:
            'Move the placed element to another corner or grid cell, shrink it, or give it a ' +
            'fixed `height` so it does not grow into slide text.',
          selector: item.selector,
        });
      }
    }

    return violations;
  },
};

/**
 * A placed element that overlaps visible slide chrome or occupies a corner whose brand chrome had
 * to move or hide for it.
 */
export const placedChromeRule: SlideRule = {
  /**
   * The rule id shown in findings.
   */
  id: 'placed-chrome',

  /**
   * A slide rule.
   */
  kind: 'slide',

  /**
   * What is visible changes with the step.
   */
  scope: 'step',

  /**
   * Chrome collision or displacement is a warning so the author can confirm the tradeoff.
   */
  severity: 'warning',

  /**
   * The sentence `deckster lint --help` lists for the rule.
   */
  description: 'A placed element overlaps slide chrome or forces it to move or hide.',

  /**
   * Reports placed elements that directly overlap measured `.kit-chrome` items or cover a corner
   * configured with active brand chrome.
   */
  check: (input) => {
    const { snapshot, brand } = input;
    const placed = placedElements(snapshot);
    if (placed.length === 0) {
      return [];
    }

    const measuredChrome = snapshot.chrome ?? [];
    const plan = chromeBeforePlacement(input);
    const violations: RuleViolation[] = [];
    for (const item of placed) {
      const { boxedPage, pageBox } = plan;
      if (boxedPage !== undefined && pageBox !== undefined) {
        const [x, y, width, height] = pageBox;
        if (overlapsChrome(item.rect, { x, y, width, height })) {
          violations.push({
            message:
              `${describePlaced(item)} covers the ${boxedPage.name} chrome box, causing it to ` +
              'move or hide.',
            fix: 'Move the placed element or adjust the page box in layouts.ts.',
            selector: item.selector,
          });
        }
      }

      const hit = measuredChrome.find((chromeItem) => overlapsChrome(item.rect, chromeItem.box));
      if (hit !== undefined) {
        violations.push({
          message: `${describePlaced(item)} overlaps slide chrome (${hit.name} in ${hit.position}).`,
          fix:
            'Move the placed element out of the chrome corner, or hide chrome on this slide ' +
            'with `chrome: false` in frontmatter.',
          selector: item.selector,
        });
        continue;
      }

      const { x, y, width, height } = item.rect;
      const tolerance = OVERFLOW_TOLERANCE_PX;
      const covered = positionsCoveredByBox(
        [x + tolerance, y + tolerance, width - tolerance * 2, height - tolerance * 2],
        brand.tokens.spacing.margin,
      );
      const position = covered.find((candidate) => plan.positions[candidate].length > 0);
      if (position !== undefined) {
        const items = plan.positions[position].map(({ name }) => name);
        violations.push({
          message:
            `${describePlaced(item)} sits in the ${position} chrome position, causing the ` +
            `slide's ${items.join(' and ')} to move or hide.`,
          fix:
            'Move the placed element to an open corner or inside the safe zone, or hide chrome ' +
            'on this slide with `chrome: false`.',
          selector: item.selector,
        });
      }
    }

    return violations;
  },
};

/**
 * Checks measured chrome overlap in canvas pixels, allowing for capture rounding.
 */
function overlapsChrome(item: Box, chrome: Box): boolean {
  const overlap = overlapOf(item, chrome);
  return overlap.width > OVERFLOW_TOLERANCE_PX && overlap.height > OVERFLOW_TOLERANCE_PX;
}

/**
 * Too many placed elements on a single slide: more than {@link PLACED_MAX_COUNT} indicates the
 * slide is being composed by hand instead of using a layout.
 */
export const placedCountRule: SlideRule = {
  /**
   * The rule id shown in findings.
   */
  id: 'placed-count',

  /**
   * A slide rule.
   */
  kind: 'slide',

  /**
   * What is visible changes with the step.
   */
  scope: 'step',

  /**
   * Exceeding the placed-element cap fails the deck.
   */
  severity: 'error',

  /**
   * The sentence `deckster lint --help` lists for the rule.
   */
  description: `A slide has more than ${PLACED_MAX_COUNT} placed elements.`,

  /**
   * Reports slides with more than {@link PLACED_MAX_COUNT} visible placed elements.
   */
  check: ({ snapshot }) => {
    const placed = placedElements(snapshot);
    if (placed.length <= PLACED_MAX_COUNT) {
      return [];
    }

    return [
      {
        message:
          `The slide has ${placed.length} placed elements; the maximum is ` +
          `${PLACED_MAX_COUNT}.`,
        fix:
          'Use a layout (such as `split`, `columns`, `cards` or `bento`) instead of placing many ' +
          'boxes by hand, and keep placed elements to brief callouts, badges or labels.',
        selector: null,
        key: 'placed-count',
      },
    ];
  },
};

/**
 * Placed elements carrying too many words, either inside a single element (over
 * {@link PLACED_MAX_WORDS_PER_ELEMENT}) or across all placed elements on the slide (over
 * {@link PLACED_MAX_WORDS_PER_SLIDE}).
 */
export const placedWordsRule: SlideRule = {
  /**
   * The rule id shown in findings.
   */
  id: 'placed-words',

  /**
   * A slide rule.
   */
  kind: 'slide',

  /**
   * What is visible changes with the step.
   */
  scope: 'step',

  /**
   * Wordy placed elements warn so long copy moves back into layout slots.
   */
  severity: 'warning',

  /**
   * The sentence `deckster lint --help` lists for the rule.
   */
  description:
    `Placed elements exceed ${PLACED_MAX_WORDS_PER_ELEMENT} words in one box or ` +
    `${PLACED_MAX_WORDS_PER_SLIDE} words across the slide.`,

  /**
   * Reports individual placed elements and slides whose placed text exceeds the word caps.
   */
  check: ({ snapshot }) => {
    const placed = placedElements(snapshot);
    if (placed.length === 0) {
      return [];
    }

    const violations: RuleViolation[] = [];
    let totalWords = 0;
    for (const item of placed) {
      const words = placedWordCount(item.index, snapshot);
      totalWords += words;
      if (words > PLACED_MAX_WORDS_PER_ELEMENT) {
        violations.push({
          message:
            `${describePlaced(item)} holds ${words} words; the maximum per placed element is ` +
            `${PLACED_MAX_WORDS_PER_ELEMENT}.`,
          fix: 'Shorten the text to a brief label or callout, or move longer copy into a layout slot.',
          selector: item.selector,
        });
      }
    }

    if (totalWords > PLACED_MAX_WORDS_PER_SLIDE) {
      violations.push({
        message:
          `Placed elements on this slide hold ${totalWords} words in total; the maximum is ` +
          `${PLACED_MAX_WORDS_PER_SLIDE}.`,
        fix: 'Trim placed copy or move the content into a layout slot instead of floating boxes.',
        selector: null,
        key: 'placed-words-slide',
      });
    }

    return violations;
  },
};

/**
 * A placed element outside `zone="canvas"` that covers more than {@link PLACED_MAX_SAFE_AREA_RATIO}
 * of the safe area: a box that large belongs in a layout.
 */
export const placedSizeRule: SlideRule = {
  /**
   * The rule id shown in findings.
   */
  id: 'placed-size',

  /**
   * A slide rule.
   */
  kind: 'slide',

  /**
   * What is visible changes with the step.
   */
  scope: 'step',

  /**
   * Oversized placed elements warn and steer toward a layout.
   */
  severity: 'warning',

  /**
   * The sentence `deckster lint --help` lists for the rule.
   */
  description:
    `A placed element outside zone="canvas" covers more than ` +
    `${Math.round(PLACED_MAX_SAFE_AREA_RATIO * PERCENT)}% of the safe area.`,

  /**
   * Reports every non-canvas placed element covering more than the safe-area ratio cap.
   */
  check: ({ snapshot, brand }) => {
    const [, , safeW, safeH] = zoneRect('safe', brand.tokens.spacing);
    const safeArea = safeW * safeH;
    if (safeArea <= 0) {
      return [];
    }

    const maxPercent = Math.round(PLACED_MAX_SAFE_AREA_RATIO * PERCENT);
    const violations: RuleViolation[] = [];
    for (const item of placedElements(snapshot)) {
      if (placedZoneOf(item) === 'canvas') {
        continue;
      }

      const ratio = (item.rect.width * item.rect.height) / safeArea;
      if (ratio > PLACED_MAX_SAFE_AREA_RATIO) {
        const coveredPercent = Math.round(ratio * PERCENT);
        violations.push({
          message:
            `${describePlaced(item)} covers ${coveredPercent}% of the safe area; placed ` +
            `elements should stay under ${maxPercent}%.`,
          fix:
            'A box this large is a layout, not a callout. Pick a layout such as `split`, ' +
            '`columns` or `cards`, shrink the box, or use `zone="canvas"` for full-bleed art.',
          selector: item.selector,
        });
      }
    }

    return violations;
  },
};

/**
 * A placed element using raw canvas pixel coordinates (`box={[x, y, w, h]}`), reported at `info`
 * severity with the nearest named `place` or grid cell suggestion.
 */
export const placedPixelsRule: SlideRule = {
  /**
   * The rule id shown in findings.
   */
  id: 'placed-pixels',

  /**
   * A slide rule.
   */
  kind: 'slide',

  /**
   * What is visible changes with the step.
   */
  scope: 'step',

  /**
   * Pixel coordinates are allowed as an escape hatch and reported as info, never failing lint.
   */
  severity: 'info',

  /**
   * The sentence `deckster lint --help` lists for the rule.
   */
  description: 'A placed element uses raw pixel coordinates instead of a named place or grid cell.',

  /**
   * Reports every visible placed element placed in `box` mode with its nearest idiomatic place.
   */
  check: ({ snapshot, brand }) => {
    const violations: RuleViolation[] = [];
    for (const item of placedElements(snapshot)) {
      if (item.data[PLACED_MODE_ATTRIBUTE] !== 'box') {
        continue;
      }

      const box: [number, number, number, number] = [
        Math.round(item.rect.x),
        Math.round(item.rect.y),
        Math.round(item.rect.width),
        Math.round(item.rect.height),
      ];
      const suggestion = nearestPlaceSuggestion(box, brand.tokens.spacing);
      violations.push({
        message: `${describePlaced(item)} uses pixel coordinates (\`box={[${box.join(', ')}]}\`).`,
        fix: `Replace \`box\` with \`${suggestion}\` so it follows the brand's margins and grid.`,
        selector: item.selector,
      });
    }

    return violations;
  },
};

/**
 * Visible placed element roots on the slide, skipping hidden or unrevealed `<Step>` elements and
 * zero-size boxes.
 *
 * @param snapshot - The measured slide.
 */
function placedElements(snapshot: StepSnapshot): ElementSnapshot[] {
  return snapshot.elements.filter(
    (element) =>
      element.data[PLACED_ATTRIBUTE] !== undefined &&
      element.opacity >= MIN_VISIBLE_OPACITY &&
      element.rect.width > 0 &&
      element.rect.height > 0,
  );
}

/**
 * Indexes of every placed element root in the snapshot, regardless of opacity, so text inside an
 * unrevealed placed element is still recognized as placed.
 *
 * @param snapshot - The measured slide.
 */
function allPlacedRootIndexes(snapshot: StepSnapshot): ReadonlySet<number> {
  return new Set(
    snapshot.elements
      .filter((element) => element.data[PLACED_ATTRIBUTE] !== undefined)
      .map((element) => element.index),
  );
}

/**
 * Whether an element is a placed root or sits inside one.
 *
 * @param element - A measured element.
 * @param snapshot - The measured slide.
 * @param placedRoots - Indexes of all placed root elements.
 */
function isInsidePlaced(
  element: ElementSnapshot,
  snapshot: StepSnapshot,
  placedRoots: ReadonlySet<number>,
): boolean {
  return (
    placedRoots.has(element.index) ||
    ancestorsOf(element, snapshot).some((ancestor) => placedRoots.has(ancestor))
  );
}

/**
 * Counts words across a placed element and all its visible, non-decorative descendants.
 *
 * @param rootIndex - Index of the placed root element.
 * @param snapshot - The measured slide.
 */
function placedWordCount(rootIndex: number, snapshot: StepSnapshot): number {
  let words = 0;
  for (const element of snapshot.elements) {
    const belongs =
      element.index === rootIndex || ancestorsOf(element, snapshot).includes(rootIndex);
    if (!belongs || element.decorative || element.opacity < MIN_VISIBLE_OPACITY) {
      continue;
    }

    const trimmed = element.text.trim();
    if (trimmed !== '') {
      words += trimmed.split(WHITESPACE_PATTERN).length;
    }
  }

  return words;
}

/**
 * Names a placed element cleanly for lint messages.
 *
 * @param element - A placed root element.
 */
function describePlaced(element: ElementSnapshot): string {
  const kind = element.data[PLACED_ATTRIBUTE];
  let tag = '<Place>';
  if (kind === 'shape') {
    tag = '<Shape>';
  } else if (kind === 'text') {
    tag = '<Text>';
  }

  const name = element.data[PLACED_NAME_ATTRIBUTE];
  if (name !== undefined && name !== '') {
    return `${tag} "${name}"`;
  }

  const spec = element.data[PLACED_SPEC_ATTRIBUTE];
  return spec !== undefined && spec !== '' ? `${tag} (${spec})` : `${tag} \`${element.selector}\``;
}

/**
 * Reads a placed element's zone attribute, defaulting to `safe`.
 *
 * @param element - A placed root element.
 */
function placedZoneOf(element: ElementSnapshot): PlacedZone {
  const raw = element.data[PLACED_ZONE_ATTRIBUTE];
  if (raw !== undefined && (PLACED_ZONES as readonly string[]).includes(raw)) {
    return raw as PlacedZone;
  }

  return 'safe';
}

/**
 * Converts a {@link PlacedZone} rectangle into a {@link Box}.
 *
 * @param zone - The slide zone.
 * @param spacing - Brand spacing tokens.
 */
function zoneBox(zone: PlacedZone, spacing: SpacingTokens): Box {
  const [x, y, width, height] = zoneRect(zone, spacing);
  return { x, y, width, height };
}

/**
 * Computes how far `rect` sticks past each edge of `bounds`.
 *
 * @param rect - The element's box.
 * @param bounds - The containing boundary.
 */
function overhangPast(rect: Box, bounds: Box): EdgeOverhang {
  return {
    left: bounds.x - rect.x,
    top: bounds.y - rect.y,
    right: rect.x + rect.width - (bounds.x + bounds.width),
    bottom: rect.y + rect.height - (bounds.y + bounds.height),
  };
}

/**
 * The edge names where overhang exceeds {@link OVERFLOW_TOLERANCE_PX}.
 *
 * @param sides - Overhang distances per edge.
 */
function exceedingEdges(sides: EdgeOverhang): (keyof EdgeOverhang)[] {
  const names: (keyof EdgeOverhang)[] = ['left', 'top', 'right', 'bottom'];
  return names.filter((name) => sides[name] > OVERFLOW_TOLERANCE_PX);
}

/**
 * Formats overhanging edges for a finding message, such as `24px past the right edge`.
 *
 * @param sides - Overhang distances per edge.
 * @param edges - Edges that exceed the tolerance.
 */
function formatOverhang(sides: EdgeOverhang, edges: readonly (keyof EdgeOverhang)[]): string {
  return edges.map((name) => `${Math.round(sides[name])}px past the ${name} edge`).join(', ');
}

/**
 * Plans the slide without placed elements to identify the items those elements displaced.
 */
function chromeBeforePlacement({
  brand,
  slide,
  deck,
  snapshot,
  layout,
}: SlideRuleInput): ReturnType<typeof planChrome> {
  const { chrome, logo, layouts, spacing } = brand.tokens;
  const own = layouts.find((candidate) => candidate.name === slide.layout);
  return planChrome({
    chrome,
    deckChrome: deck.chrome,
    title: deck.title,
    date: deck.date,
    section: currentSectionTitle(deck.slides, slide.index),
    role: layout?.role ?? own?.role,
    defaultChrome: layout === undefined ? undefined : layoutChromeDefault(layout),
    index: slide.index,
    hidden: deck.slides.map((candidate) => candidate.hidden),
    frontmatter: slide.frontmatter,
    bleed: snapshot.chromeDiagnostics?.bleed ?? [],
    layoutChrome: own?.chrome,
    mediaBoxes: filledMediaBoxes(
      own?.regions ?? [],
      snapshot.slots.map(({ name }) => name),
    ),
    margin: spacing.margin,
    logoAvailable: logo.variants[brand.surface.logo] !== undefined,
  });
}
