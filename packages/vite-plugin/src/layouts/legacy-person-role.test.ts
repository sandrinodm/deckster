import { defineLayoutContract } from '@deckster/engine/layout';
import { Schema } from 'effect';
import { describe, expect, it } from 'vite-plus/test';

import { checkContract } from '#layouts/check-contract.ts';
import { adaptLegacyPersonRole, normalizePersonRole } from '#layouts/legacy-person-role.ts';

/**
 * An ejected layout with a required attribution under the old field name.
 */
const oldLayout = defineLayoutContract({
  name: 'profile',
  description: 'Introduces a person.',
  schema: Schema.Struct({ role: Schema.NonEmptyString }),
  slots: {},
  budget: {},
  example: { frontmatter: { role: 'Programme lead' }, body: 'A short biography.' },
});

describe('legacy layout attribution', () => {
  it('keeps old source valid and distinguishes the slide role from the person’s role', () => {
    expect(checkContract(oldLayout)).toEqual([]);
    const contract = adaptLegacyPersonRole(oldLayout);
    expect(contract.schema.fields).toHaveProperty('personRole');
    expect(contract.schema.fields).not.toHaveProperty('role');
    expect(normalizePersonRole({ role: 'Programme lead' }, contract)).toEqual({
      personRole: 'Programme lead',
    });
    const newSlide = { role: 'cover', personRole: 'Programme lead' };
    expect(normalizePersonRole(newSlide, contract)).toEqual(newSlide);
  });
});
