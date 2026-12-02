import type { ChromeTokens } from '@deckster/brand';
import type { ChromeText, DeckChromeConfig } from '@deckster/engine/chrome-config';
import type { DeckConfig } from '@deckster/engine/config';
import type { DocumentMetadata } from '@deckster/engine/document-metadata';

/**
 * Resolves the document-wide classification and Purview label for both export formats.
 */
export function resolveDocumentMetadata(
  config: DeckConfig,
  chrome: ChromeTokens,
): DocumentMetadata {
  const { classification: explicit, sensitivityLabel, ...metadata } = config.metadata ?? {};
  const definition = chrome.items['classification'];
  const brandText = definition?.kind === 'text' ? defaultText(definition.text) : undefined;
  const deckText = classificationOverride(config.chrome?.['classification']);
  const classification = (explicit ?? deckText ?? brandText)?.trim();
  const labels = chrome.sensitivityLabels ?? {};
  const match = matchingLabel(labels, classification);
  const label = sensitivityLabel ?? (match === undefined ? undefined : labels[match]);
  const properties = classification ? { ...metadata, classification } : metadata;
  if (label === undefined) {
    return properties;
  }

  const name = label.name ?? (sensitivityLabel === undefined ? match : classification);
  return {
    ...properties,
    sensitivityLabel: { ...label, name: name || label.id, method: label.method ?? 'Standard' },
  };
}

/**
 * The deck-wide text of a classification override, including the form with an on-list.
 */
function classificationOverride(value: DeckChromeConfig[string] | undefined): string | undefined {
  if (value === false) {
    return '';
  }

  if (typeof value !== 'object') {
    return typeof value === 'string' ? value : undefined;
  }

  if ('text' in value || 'on' in value) {
    return defaultText(value.text);
  }

  return 'default' in value ? value.default : undefined;
}

/**
 * Reads the default text shared by roles, ignoring individual role variations.
 */
function defaultText(text: ChromeText | undefined): string | undefined {
  return typeof text === 'string' ? text : text?.default;
}

/**
 * Finds the authored label key, preferring an exact match to a case-insensitive one.
 */
function matchingLabel(
  labels: NonNullable<ChromeTokens['sensitivityLabels']>,
  classification: string | undefined,
): string | undefined {
  if (classification === undefined || classification === '') {
    return undefined;
  }

  if (Object.hasOwn(labels, classification)) {
    return classification;
  }

  const folded = classification.toLowerCase();
  return Object.keys(labels).find((key) => key.toLowerCase() === folded);
}
