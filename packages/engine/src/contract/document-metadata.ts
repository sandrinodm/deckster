import { Schema } from 'effect';

/**
 * The unbraced GUID format used for both Purview IDs.
 */
const GUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;

/**
 * An identifier for a sensitivity label or its tenant.
 */
const Guid = Schema.String.check(
  Schema.isPattern(GUID_PATTERN, {
    message: 'Expected a GUID such as 12345678-1234-1234-1234-123456789abc',
  }),
);

/**
 * A Purview sensitivity label supplied by a brand or directly by a deck.
 */
export const SensitivityLabelSpec = Schema.Struct({
  id: Guid,
  siteId: Guid,
  name: Schema.optionalKey(Schema.NonEmptyString),
  method: Schema.optionalKey(Schema.Literals(['Privileged', 'Standard'])),
});

/**
 * A deck's optional document properties for PDF and PowerPoint.
 */
export const DeckMetadata = Schema.Struct({
  author: Schema.optionalKey(Schema.String),
  subject: Schema.optionalKey(Schema.String),
  keywords: Schema.optionalKey(Schema.Array(Schema.String)),
  classification: Schema.optionalKey(Schema.String),
  sensitivityLabel: Schema.optionalKey(SensitivityLabelSpec),
});

/**
 * A deck's decoded document properties.
 */
export type DeckMetadata = typeof DeckMetadata.Type;

/**
 * The document properties after applying classification and label defaults.
 */
export type DocumentMetadata = Omit<DeckMetadata, 'sensitivityLabel'> & {
  /**
   * The Purview label with its name and assignment method resolved.
   */
  sensitivityLabel?: Required<typeof SensitivityLabelSpec.Type>;
};
