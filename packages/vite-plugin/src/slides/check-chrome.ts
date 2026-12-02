import { Effect } from 'effect';

import type { SlideBrand } from '#slides/check-surface.ts';

import { invalidFields, type DeckBuildError, type FileRef, type Problem } from '#errors.ts';

/**
 * Finds undeclared chrome names. Decks can also configure the reserved progress bar.
 */
export function chromeNameProblems(
  chrome: unknown,
  brand: Pick<SlideBrand, 'name' | 'chromeItems'> | undefined,
  scope: 'deck' | 'slide',
): Problem[] {
  if (typeof chrome !== 'object' || chrome === null || brand?.chromeItems === undefined) {
    return [];
  }

  const valid = scope === 'deck' ? [...brand.chromeItems, 'progress'] : brand.chromeItems;
  const list = valid.length === 0 ? 'none' : valid.join(', ');
  return Object.keys(chrome)
    .filter((name) => !valid.includes(name))
    .map((name) => ({
      code: 'chrome-unknown-item',
      message: `chrome.${name}: The ${brand.name} brand has no "${name}" chrome item.`,
      fix: `Use a declared chrome item or remove this override. Valid names: ${list}.`,
    }));
}

/**
 * Reports undeclared names against the deck's active brand before rendering.
 */
export function checkChrome(
  chrome: unknown,
  brand: SlideBrand | undefined,
  ref: FileRef,
  scope: 'deck' | 'slide',
): Effect.Effect<void, DeckBuildError> {
  const problems = chromeNameProblems(chrome, brand, scope);
  if (problems.length === 0) {
    return Effect.void;
  }

  const what = scope === 'deck' ? 'deck config' : 'frontmatter';
  return invalidFields(ref, what, problems);
}
