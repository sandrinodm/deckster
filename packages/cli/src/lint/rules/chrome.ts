import type { BrandTokens } from '@deckster/brand';
import type { DeckChromeConfig } from '@deckster/engine/chrome-config';

import { chromeNameProblems } from '@deckster/vite-plugin';

import type { Box, DeckRule, LintFinding, RuleViolation, SlideRule } from '#lint/types.ts';

import { OVERFLOW_TOLERANCE_PX } from '#lint/limits.ts';
import { overlapOf } from '#lint/rules/elements.ts';

/**
 * Reports required items that could not clear any of their positions.
 */
export const chromeLabelHiddenRule: SlideRule = {
  /**
   * The rule id for an unplaceable label.
   */
  id: 'chrome-label-hidden',

  /**
   * A slide rule evaluated once per slide.
   */
  kind: 'slide',

  /**
   * Placement is defined by the slide, so only its last step is needed.
   */
  scope: 'slide',

  /**
   * A missing required label fails lint.
   */
  severity: 'error',

  /**
   * The rule summary shown in help.
   */
  description: 'A required chrome item has no clear position on the slide.',

  /**
   * Reads the planner's result even when no chrome is visible.
   */
  check: ({ snapshot }) =>
    (snapshot.chromeDiagnostics?.hidden ?? []).map((name) => ({
      message: `The required "${name}" chrome item could not be placed.`,
      fix: "Leave room in a chrome band or change the item's preferred position in the brand.",
      selector: null,
    })),
};

/**
 * Reports deliberate removal of a required item.
 */
export const chromeLabelRemovedRule: SlideRule = {
  /**
   * The rule id for a removed label.
   */
  id: 'chrome-label-removed',

  /**
   * A slide rule evaluated once per slide.
   */
  kind: 'slide',

  /**
   * The override applies to the whole slide.
   */
  scope: 'slide',

  /**
   * An explicit removal is allowed.
   */
  severity: 'info',

  /**
   * The rule summary shown in help.
   */
  description: 'The slide explicitly removes a required chrome item by name.',

  /**
   * Reads named removals from the planner.
   */
  check: ({ snapshot }) =>
    (snapshot.chromeDiagnostics?.removed ?? []).map((name) => ({
      message: `This slide explicitly removes the required "${name}" chrome item.`,
      fix: `Remove \`chrome.${name}: false\` to keep the item on this slide.`,
      selector: null,
    })),
};

/**
 * Reports items that leave their measured band or run into another item.
 */
export const chromeOverlapRule: SlideRule = {
  /**
   * The rule id for crowded chrome.
   */
  id: 'chrome-overlap',

  /**
   * A rendered slide rule.
   */
  kind: 'slide',

  /**
   * Checks the geometry on the slide's final step.
   */
  scope: 'slide',

  /**
   * Crowding can be reviewed without blocking the deck.
   */
  severity: 'warning',

  /**
   * The rule summary shown in help.
   */
  description: 'Rendered chrome items overlap or extend outside their band or page box.',

  /**
   * Reports each overflowing item and each overlapping pair once.
   */
  check: ({ snapshot }) => {
    const items = snapshot.chrome ?? [];
    const findings: RuleViolation[] = [];
    for (const [index, item] of items.entries()) {
      if (item.band !== undefined && leavesBox(item.box, item.band)) {
        findings.push({
          message: `The "${item.name}" chrome item extends outside its ${item.position} bounds.`,
          fix: 'Shorten the chrome text, use a smaller type step or give the item more room.',
          selector: null,
        });
      }

      for (const other of items.slice(index + 1)) {
        const overlap = overlapOf(item.box, other.box);
        if (overlap.width > OVERFLOW_TOLERANCE_PX && overlap.height > OVERFLOW_TOLERANCE_PX) {
          findings.push({
            message: `The "${item.name}" and "${other.name}" chrome items overlap.`,
            fix: 'Shorten an item, move it to another position or hide an optional item.',
            selector: null,
          });
        }
      }
    }

    return findings;
  },
};

/**
 * Reports names the deck or a slide tries to override without declaring them in the brand.
 */
export const chromeUnknownItemRule: DeckRule = {
  /**
   * The id shared with build diagnostics.
   */
  id: 'chrome-unknown-item',

  /**
   * Checks deck and slide sources.
   */
  kind: 'deck',

  /**
   * An unknown name fails the deck.
   */
  severity: 'error',

  /**
   * The rule summary shown in help.
   */
  description: 'The deck or a slide names a chrome item the active brand does not declare.',

  /**
   * Checks the deck and its slides against the same names as the build.
   */
  check: ({ deck, brand }) => {
    const summary = chromeBrand(brand.tokens);
    const config = chromeNameProblems(deck.chrome, summary, 'deck').map((problem) => ({
      ...problem,
      slide: null,
      selector: null,
    }));
    const slides = deck.slides.flatMap((slide) =>
      chromeNameProblems(slide.frontmatter.chrome, summary, 'slide').map((problem) => ({
        ...problem,
        slide: slide.id,
        selector: null,
      })),
    );
    return [...config, ...slides];
  },
};

/**
 * Checks the deck config before opening a page that would fail to build.
 */
export function deckChromeFindings(
  chrome: DeckChromeConfig | undefined,
  brand: BrandTokens,
  file: string,
): LintFinding[] {
  return chromeNameProblems(chrome, chromeBrand(brand), 'deck').map(({ message, fix }) => ({
    rule: chromeUnknownItemRule.id,
    severity: chromeUnknownItemRule.severity,
    slide: null,
    step: null,
    selector: null,
    file,
    message,
    fix,
  }));
}

/**
 * The active brand and its allowed item names.
 */
function chromeBrand(tokens: BrandTokens): { name: string; chromeItems: string[] } {
  return { name: tokens.name, chromeItems: Object.keys(tokens.chrome.items) };
}

/**
 * Allows for subpixel differences at the edges of measured boxes.
 */
function leavesBox(item: Box, band: Box): boolean {
  const edges = [
    band.x - item.x,
    band.y - item.y,
    item.x + item.width - band.x - band.width,
    item.y + item.height - band.y - band.height,
  ];
  return edges.some((distance) => distance > OVERFLOW_TOLERANCE_PX);
}
