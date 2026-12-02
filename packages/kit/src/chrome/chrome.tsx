import type { ReactNode } from 'react';

import { brandVariables, cssVar, DEFAULT_SURFACE } from '@deckster/brand';
import { getBrand } from '@deckster/brand/runtime';
import { useDeck, useLayouts, useSlide, useStatic, type BleedSide } from '@deckster/engine';
import { useEffect, useState } from 'react';

import {
  CHROME_BANDS,
  CHROME_POSITIONS,
  currentSectionTitle,
  filledMediaBoxes,
  planChrome,
  type ChromeBand,
  type ChromePosition,
  type PlannedChromeBand,
  type PlannedChromeItem,
  type ChromePlan,
} from '#chrome/chrome-plan.ts';
import { brandLayoutData } from '#layouts/brand-layout.tsx';
import { resolvePlace } from '#place/resolve-place.ts';

/**
 * Converts the progress fraction to a CSS percentage.
 */
const PERCENT = 100;

/**
 * No background, so the chrome layers can carry a surface's colors without painting over the slide;
 * the brand's surface rule paints every element that names a surface.
 */
const TRANSPARENT = {
  /**
   * Paints nothing behind the chrome.
   */
  background: 'none',
} as const;

/**
 * What the chrome looks like for one slide: its surface and where its items sit. A change of look
 * cross-fades; a change of page number alone does not.
 */
type ChromeLook = {
  /**
   * The surface of the slide, for colors and the logo variant.
   */
  surface: string;

  /**
   * The plan for the slide.
   */
  plan: ChromePlan;

  /**
   * Media coverage the runtime layout reports for this look.
   */
  bleed: readonly BleedSide[];

  /**
   * The surface and the corners' contents, as one string to compare looks by.
   */
  key: string;

  /**
   * The page number, as a string to tell a new slide with the same look from the same slide.
   */
  detail: string;
};

/**
 * One layer of chrome on screen: the current look, or the previous one fading out under the slide
 * transition.
 */
type ChromeLayer = ChromeLook & {
  /**
   * A number unique among the layers, for React.
   */
  id: number;

  /**
   * Whether the layer is the previous look, fading out.
   */
  leaving: boolean;

  /**
   * Whether the layer replaced another look and fades in over it.
   */
  entering: boolean;
};

/**
 * Draws the plan over the stage and cross-fades when item text, styling or placement changes.
 */
export function Chrome(): ReactNode {
  const { brand } = getBrand();
  const look = useChromeLook();
  const layers = useChromeLayers(look, brand.motion.transition.duration);
  const { progress } = brand.chrome;
  return (
    <div
      className="kit-chrome"
      data-transition={brand.motion.transition.kind}
      data-surface={look.surface}
      data-visible={look.plan.visible}
      data-chrome-bleed={look.bleed.join(' ')}
      data-chrome-hidden-keep={look.plan.hiddenKeepItems.join(' ')}
      data-chrome-removed-keep={look.plan.removedKeepItems.join(' ')}
      aria-hidden="true"
      style={TRANSPARENT}>
      {layers.map((layer) => (
        <div
          key={layer.id}
          className="kit-chrome-layer"
          data-surface={layer.surface}
          data-leaving={layer.leaving}
          data-entering={layer.entering}
          style={TRANSPARENT}>
          {CHROME_POSITIONS.map((position) => (
            <ChromePositionItems
              key={position}
              position={position}
              items={layer.plan.positions[position]}
              surface={layer.surface}
            />
          ))}
          {layer.plan.pageBox === undefined || layer.plan.boxedPage === undefined ? null : (
            <ChromeText item={layer.plan.boxedPage} box={layer.plan.pageBox} />
          )}
        </div>
      ))}
      {look.plan.progressShown ? (
        <div
          className="kit-chrome-progress"
          data-chrome-item="progress"
          data-chrome-kind="progress"
          data-edge={progress.edge}
          style={{ height: progress.thickness, width: `${look.plan.progress * PERCENT}%` }}
        />
      ) : null}
    </div>
  );
}

/**
 * Draws decorative bands inside the slide so they move with its layout below placed content.
 */
export function ChromeBands(): ReactNode {
  const { index } = useSlide();
  const { plan } = useChromePlan(index);
  if (plan.bands.top === undefined && plan.bands.bottom === undefined) {
    return null;
  }

  return (
    <div className="kit-chrome-bands" aria-hidden="true">
      {CHROME_BANDS.map((band) => (
        <ChromeBandBar key={band} band={band} paint={plan.bands[band]} />
      ))}
    </div>
  );
}

/**
 * The chrome's look for the slide on screen, with the positions its layout's media covers.
 */
function useChromeLook(): ChromeLook {
  const { plan, bleed, surface } = useChromePlan();
  return {
    surface,
    plan,
    bleed,
    key: chromeLookKey(surface, plan),
    detail: plan.pageText,
  };
}

/**
 * Resolves the bands and anchored items from the same slide metadata.
 */
function useChromePlan(slideIndex?: number): Pick<ChromeLook, 'plan' | 'surface' | 'bleed'> {
  const deck = useDeck();
  const layouts = useLayouts();
  const { brand } = getBrand();
  const index = slideIndex ?? deck.position.slide;
  const entry = deck.manifest.slides[index]?.module.slideMeta;
  const frontmatter = entry?.frontmatter ?? { layout: 'default' };
  const slots = entry?.slots ?? [];
  const definition = layouts.get(frontmatter.layout);
  const own = brandLayoutData(definition);
  // Brand layouts supply canvas rectangles. Code layouts declare which band positions they cover.
  const bleed: readonly BleedSide[] =
    own === undefined ? (definition?.bleed?.({ frontmatter, slots }) ?? []) : [];
  const mediaBoxes = filledMediaBoxes(own?.regions ?? [], slots);
  const placedBoxes = entry?.placed?.map((item) => resolvePlace(item, brand.spacing).rect);
  const surface = frontmatter.surface ?? DEFAULT_SURFACE;
  const logo = getBrand(surface).logo;
  const plan = planChrome({
    chrome: brand.chrome,
    deckChrome: deck.manifest.chrome,
    title: deck.manifest.title,
    date: deck.manifest.date,
    section: currentSectionTitle(deck.slides, index),
    role: entry?.role ?? own?.role,
    defaultChrome: entry?.defaultChrome,
    index,
    hidden: deck.slides.map((slide) => slide.hidden),
    frontmatter,
    bleed,
    margin: brand.spacing.margin,
    layoutChrome: own?.chrome,
    mediaBoxes,
    placedBoxes,
    logoAvailable: logo.shown,
  });
  return { surface, plan, bleed };
}

/**
 * Compares positions and displayed text with the page substitutions replaced by their markers.
 */
function chromeLookKey(surface: string, plan: ChromePlan): string {
  /**
   * Keeps numeric tokens distinct from literal text with the same spelling.
   */
  const itemKey = ({ text, pageParts, ...item }: PlannedChromeItem): unknown => [
    item,
    pageParts?.map((part) => (part.token === undefined ? part.text : [part.token])) ?? text,
  ];
  const positions = CHROME_POSITIONS.map((position) => plan.positions[position].map(itemKey));
  const boxed = plan.boxedPage === undefined ? null : itemKey(plan.boxedPage);
  return JSON.stringify([surface, positions, plan.pageBox, boxed]);
}

/**
 * The chrome layers to draw: the current look on top and, for one slide transition after the look
 * changes, the previous look fading out under it. In static mode there is only ever the current
 * look.
 *
 * @param look - The current look.
 * @param durationMs - The brand's slide transition duration, after which the old look is dropped.
 */
function useChromeLayers(look: ChromeLook, durationMs: number): readonly ChromeLayer[] {
  const isStatic = useStatic();
  const [layers, setLayers] = useState<readonly ChromeLayer[]>(() => [
    { ...look, id: 0, leaving: false, entering: false },
  ]);
  const top = layers.at(-1);
  if (top !== undefined && top.key !== look.key) {
    const entering = { ...look, id: top.id + 1, leaving: false, entering: !isStatic };
    setLayers(isStatic ? [entering] : [{ ...top, leaving: true }, entering]);
  } else if (top !== undefined && top.detail !== look.detail) {
    // The same look on another slide: only the page number changes, in place.
    setLayers([...layers.slice(0, -1), { ...top, plan: look.plan, detail: look.detail }]);
  }

  const hasLeaving = layers.some((layer) => layer.leaving);
  useEffect(() => {
    if (!hasLeaving) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setLayers((current) => current.filter((layer) => !layer.leaving));
    }, durationMs);
    return () => clearTimeout(timer);
  }, [hasLeaving, top?.id, durationMs]);
  return layers;
}

/**
 * Draws the margin fill and its inner divider below the chrome items.
 */
function ChromeBandBar({
  band,
  paint,
}: {
  band: ChromeBand;
  paint: PlannedChromeBand | undefined;
}): ReactNode {
  if (paint === undefined) {
    return null;
  }

  const { background, rule } = paint;
  const border =
    rule === undefined
      ? undefined
      : `${rule.width}px solid ${cssVar(brandVariables.role(rule.color))}`;
  return (
    <div
      className="kit-chrome-band"
      data-band={band}
      data-chrome-item={`band-${band}`}
      data-chrome-kind="band"
      style={{
        backgroundColor:
          background === undefined ? undefined : cssVar(brandVariables.role(background)),
        borderBottom: band === 'top' ? border : undefined,
        borderTop: band === 'bottom' ? border : undefined,
      }}
    />
  );
}

/**
 * The items anchored at one position in a margin band.
 */
type ChromePositionProps = {
  /**
   * The top or bottom band anchor.
   */
  position: ChromePosition;

  /**
   * The planned items, in order.
   */
  items: readonly PlannedChromeItem[];

  /**
   * The surface used to select the logo variant.
   */
  surface: string;
};

/**
 * Renders one group of chrome in its position.
 */
function ChromePositionItems({ position, items, surface }: ChromePositionProps): ReactNode {
  if (items.length === 0) {
    return null;
  }

  return (
    <div
      className="kit-chrome-corner kit-chrome-position"
      data-corner={position}
      data-position={position}>
      {items.map((item) =>
        item.kind === 'logo' ? (
          <ChromeLogo key={item.name} item={item} surface={surface} />
        ) : (
          <ChromeText key={item.name} item={item} />
        ),
      )}
    </div>
  );
}

/**
 * Draws the mark configured for this surface.
 */
function ChromeLogo({ item, surface }: { item: PlannedChromeItem; surface: string }): ReactNode {
  const { url, height, aspect, shown } = getBrand(surface).logo;
  if (!shown) {
    return null;
  }

  return (
    <img
      className="kit-chrome-logo"
      data-chrome-item={item.name}
      data-chrome-kind={item.kind}
      src={url}
      alt=""
      width={Math.round(height * aspect)}
      height={height}
    />
  );
}

/**
 * Draws a text item or page number, optionally centred in its layout box.
 */
function ChromeText({
  item,
  box,
}: {
  item: PlannedChromeItem;
  box?: readonly [number, number, number, number];
}): ReactNode {
  const classes = ['kit-chrome-text', `kit-type-${item.type ?? 'label'}`];
  if (item.kind === 'page') {
    classes.push('kit-numeric');
  }

  const [left, top, width, height] = box ?? [];
  if (box !== undefined) {
    classes.push('kit-chrome-page-box');
  }

  return (
    <span
      className={classes.join(' ')}
      data-chrome-item={item.name}
      data-chrome-kind={item.kind}
      data-chrome-page-format={item.pageParts === undefined ? undefined : ''}
      style={{
        left,
        top,
        width,
        height,
        color: cssVar(brandVariables.role(item.color ?? 'muted')),
      }}>
      {item.pageParts?.map((part, index) =>
        part.token === undefined ? (
          part.text
        ) : (
          <span key={index} data-chrome-token={part.token}>
            {part.text}
          </span>
        ),
      ) ?? item.text}
    </span>
  );
}
