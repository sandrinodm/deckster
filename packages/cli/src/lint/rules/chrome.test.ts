import { NodeServices } from '@effect/platform-node';
import { expect, layer } from '@effect/vitest';
import { Effect } from 'effect';

import {
  chromeLabelHiddenRule,
  chromeLabelRemovedRule,
  chromeOverlapRule,
  deckChromeFindings,
} from '#lint/rules/chrome.ts';
import { slideRuleInput, testBrandTokens } from '#lint/snapshot.fixture.ts';

layer(NodeServices.layer)('chrome rules', (it) => {
  it.effect('reports blocked and explicitly removed required items at their own severity', () =>
    Effect.gen(function* () {
      const tokens = yield* testBrandTokens('default');
      const input = slideRuleInput(tokens, {
        chromeDiagnostics: { bleed: [], hidden: ['classification'], removed: ['notice'] },
      });
      expect(chromeLabelHiddenRule.severity).toBe('error');
      expect(chromeLabelHiddenRule.check(input)[0]?.message).toContain('"classification"');
      expect(chromeLabelRemovedRule.severity).toBe('info');
      expect(chromeLabelRemovedRule.check(input)[0]?.message).toContain('"notice"');
    }),
  );

  it.effect('reports crowded bands and gives overlapping items their names', () =>
    Effect.gen(function* () {
      const tokens = yield* testBrandTokens('default');
      const input = slideRuleInput(tokens, {
        chrome: [
          {
            name: 'classification',
            kind: 'text',
            position: 'bottom',
            box: { x: 470, y: 1002, width: 970, height: 32 },
            band: { x: 100, y: 1008, width: 1720, height: 72 },
          },
          {
            name: 'footer',
            kind: 'text',
            position: 'bottom-left',
            box: { x: 120, y: 1014, width: 380, height: 24 },
          },
        ],
      });
      const violations = chromeOverlapRule.check(input);
      expect(violations).toHaveLength(2);
      expect(violations[0]?.message).toContain('extends outside');
      expect(violations[1]?.message).toContain('"classification" and "footer"');
    }),
  );

  it.effect('reports an unknown deck override with the active brand’s valid names', () =>
    Effect.gen(function* () {
      const tokens = yield* testBrandTokens('default');
      const problems = deckChromeFindings(
        { clasification: 'Draft', progress: false },
        tokens,
        'deck.config.ts',
      );
      expect(problems).toEqual([
        expect.objectContaining({
          file: 'deck.config.ts',
          rule: 'chrome-unknown-item',
          severity: 'error',
          fix: expect.stringContaining('classification, progress'),
        }),
      ]);
    }),
  );
});
