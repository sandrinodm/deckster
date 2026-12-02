import type { BrandLayoutTokens } from '@deckster/brand';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vite-plus/test';

import { COVER_LAYOUT } from '#layouts/brand-layout.fixture.ts';
import { BrandLayout } from '#layouts/brand-layout.tsx';

vi.mock('@deckster/engine', async (original) => ({
  ...(await original<typeof import('@deckster/engine')>()),
  useStatic: () => true,
  useSlide: () => ({ state: 'current' }),
  useReadyHold: () => undefined,
}));

vi.mock('@deckster/brand/runtime', () => ({
  useBrand: () => ({ surface: { name: 'default', layers: [] } }),
}));

vi.mock('#foundation/backdrop.tsx', () => ({ Backdrop: () => null }));

describe('BrandLayout', () => {
  it('draws the migrated attribution for a legacy role binding, even on an explicit cover', () => {
    const layout: BrandLayoutTokens = {
      ...COVER_LAYOUT,
      fallback: 'bio',
      title: false,
      regions: [
        {
          bind: { field: 'role' },
          kind: 'text',
          box: [100, 100, 400, 60],
          align: 'start',
          anchor: 'start',
          type: 'label',
          color: undefined,
          fit: undefined,
          treatment: undefined,
        },
      ],
    };
    const html = renderToStaticMarkup(
      <BrandLayout
        layout={layout}
        slideId="bio"
        frontmatter={{ layout: layout.name, role: 'cover', personRole: 'Programme lead' }}
        slots={{}}
      />,
    );
    expect(html).toContain('Programme lead');
    expect(html).not.toContain('>cover<');
  });
});
