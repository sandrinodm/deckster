import type { BrandLayoutTokens, BrandTokens } from '@deckster/brand';

import { describe, expect, it } from 'vite-plus/test';

import type { PptxSlideInput } from '#pptx/deck-input.ts';
import type { ImageNode } from '#scene/scene.ts';

import { logoNode, slideInput, titleNode } from '#pptx/deck.fixture.ts';
import { layoutArtCount, layoutArtCounts } from '#pptx/layout-art.ts';

/**
 * A brand layout that draws one picture of art on every surface.
 */
const FRAME_LAYOUT = {
  name: 'brand-frame',
  layers: { '*': [{ type: 'image', file: 'layouts/frame.svg' }] },
  layersMode: 'replace',
  chrome: {},
} as unknown as BrandLayoutTokens;

/**
 * The parts of a brand the layout art reads.
 */
function brand(): BrandTokens {
  return { layouts: [FRAME_LAYOUT] } as unknown as BrandTokens;
}

/**
 * The layout's art as a slide draws it.
 *
 * @param src - Where the page loaded the art from.
 */
function art(src: string): ImageNode {
  return {
    ...logoNode(1, false),
    selector: 'img.art',
    src,
    backdrop: true,
    rect: { x: 0, y: 0, width: 1920, height: 1080 },
  };
}

/**
 * How a slide differs from the plain one on the frame layout.
 */
type Kind = 'plain' | 'other-art' | 'logo' | 'kit' | 'dark';

/**
 * A slide on the frame layout, or on a kit layout for `kit`.
 *
 * @param index - The deck slide index.
 * @param kind - How the slide differs.
 */
function slide(index: number, kind: Kind): PptxSlideInput {
  const nodes = [
    ...(kind === 'kit' ? [] : [art(kind === 'other-art' ? '/art/other.png' : '/art/frame.png')]),
    ...(kind === 'logo' ? [logoNode(20)] : []),
    titleNode(10, `Slide ${index}`),
  ];
  return slideInput(index, nodes, {
    layout: kind === 'kit' ? 'content' : 'brand-frame',
    ...(kind === 'dark' ? { surface: 'inverse' } : {}),
  });
}

describe('layoutArtCounts', () => {
  const kinds: Kind[] = [
    'plain',
    'kit',
    'plain',
    'other-art',
    'logo',
    'dark',
    'plain',
    'dark',
    'kit',
    'other-art',
  ];
  const slides = kinds.map((kind, index) => slide(index, kind));

  it('counts what layoutArtCount counts for each slide, in order', () => {
    for (const mode of ['hybrid', 'native', 'image'] as const) {
      const expected = slides.map((one) => layoutArtCount(one, slides, brand(), mode));
      expect(layoutArtCounts(slides, brand(), mode)).toEqual(expected);
    }
  });

  it('gives the shared art to the slides that draw it and nothing to the others', () => {
    expect(layoutArtCounts(slides, brand(), 'hybrid')).toEqual([1, 0, 1, 0, 0, 1, 1, 1, 0, 0]);
  });

  it('counts nothing for no slides', () => {
    expect(layoutArtCounts([], brand(), 'hybrid')).toEqual([]);
  });
});
