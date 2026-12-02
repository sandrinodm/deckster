import type { AnyLayoutContract, LayoutVariant } from '@deckster/engine/layout';

import { SlideRole } from '@deckster/engine/chrome-config';
import { checkLayoutFields } from '@deckster/engine/layout';
import { Predicate, Schema } from 'effect';

/**
 * Recognizes the dedicated slide roles before considering a legacy layout field.
 */
const isSlideRole = Schema.is(SlideRole);

/**
 * Whether a contract uses the older layout field reserved for a person's role.
 */
export function hasLegacyPersonRole(contract: AnyLayoutContract): boolean {
  const { fields } = contract.schema;
  return (
    Object.hasOwn(fields, 'role') &&
    !Object.hasOwn(fields, 'personRole') &&
    contract.role === undefined
  );
}

/**
 * Moves old attribution text aside so the base slide field can decode the slide role.
 */
export function normalizePersonRole(
  fields: Readonly<Record<string, unknown>>,
  contract: AnyLayoutContract,
): Readonly<Record<string, unknown>> {
  if (
    !Object.hasOwn(contract.schema.fields, 'personRole') ||
    Object.hasOwn(fields, 'personRole') ||
    typeof fields['role'] !== 'string' ||
    isSlideRole(fields['role'])
  ) {
    return fields;
  }

  return renameRole(fields);
}

/**
 * Presents a legacy contract to the build with the attribution field under its current name.
 */
export function adaptLegacyPersonRole(contract: AnyLayoutContract): AnyLayoutContract {
  if (!hasLegacyPersonRole(contract)) {
    return contract;
  }

  const { schema, example, hints, variants } = contract;
  return {
    ...contract,
    schema: Schema.Struct(renameRole(schema.fields)),
    example: { ...example, frontmatter: renameRole(example.frontmatter) },
    ...(hints === undefined ? {} : { hints: renameRole(hints) }),
    ...(variants === undefined ? {} : { variants: variants.map(renameVariant) }),
    ...legacyChecks(contract),
  };
}

/**
 * Restores the old key for checks supplied by an older layout.
 */
function legacyChecks(contract: AnyLayoutContract): Pick<AnyLayoutContract, 'checks'> {
  if (typeof contract.checks !== 'function') {
    return {};
  }

  return {
    checks: (frontmatter: unknown) => {
      const fields = Predicate.isObject(frontmatter) ? frontmatter : {};
      return checkLayoutFields(contract, { ...fields, role: fields.personRole });
    },
  };
}

/**
 * Updates a variant's conditions and path limits for the renamed field.
 */
function renameVariant(variant: LayoutVariant<string>): LayoutVariant<string> {
  const { fields, counts } = variant.when;
  const when = {
    ...variant.when,
    ...(fields === undefined ? {} : { fields: renameRole(fields) }),
    ...(counts === undefined ? {} : { counts: renameRole(counts) }),
  };
  if (variant.fields === undefined) {
    return { ...variant, when };
  }

  const limits = Object.fromEntries(
    Object.entries(variant.fields).map(([path, value]) => [
      path.replace(ROLE_PATH, 'personRole'),
      value,
    ]),
  );
  return { ...variant, when, fields: limits };
}

/**
 * Matches an attribution key at the start of a field limit path.
 */
const ROLE_PATH = /^role(?=$|[.[])/u;

/**
 * Moves the attribution to the current field, if an old key is present.
 */
function renameRole<Value>(record: Readonly<Record<string, Value>>): Record<string, Value> {
  const { role, ...fields } = record;
  return role === undefined ? fields : { ...fields, personRole: role };
}
