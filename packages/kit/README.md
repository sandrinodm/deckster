# @deckster/kit

The layouts and components every deckster deck gets: 64 brand-aware layouts, plus code, media,
link, chart, diagram and mini-app components, and the build-time MDX extension and Vite plugins
behind them.

It is a private workspace package (`workspace:*`, TypeScript source, nothing built or published).
`@deckster/vite-plugin` loads it into every deck. A deck lists it in its own `package.json` only when
a TSX slide imports from it, as `decks/showcase` does.

## What a slide sees

An MDX slide picks a layout in its frontmatter and uses kit components without imports. This is
`decks/layouts/slides/cards-principles.mdx`:

```mdx
---
layout: cards
title: Three rules decide where a tree goes
eyebrow: Planting principles
cards:
  - icon: thermometer
    title: Hottest blocks first
    text: Rank blocks by July surface heat; plant from the top.
  - icon: trees
    title: Large species only
    text: 'Plane, oak and lime: crowns that shade the road.'
  - icon: droplets
    title: Three summers of care
    text: Water, mulch and check every tree for three years.
budget: 40s
---

Every block in the ten-year plan passes all three.
```

The build checks `cards` against the layout's contract, resolves each `icon` against the brand's
icon set (an unknown name fails the build), and `deckster lint` holds the slide to the layout's budget.

A TSX slide imports the same components:

```tsx
import { Live } from '@deckster/kit';
import { Edge, Flow, Journey, Node, State } from '@deckster/kit/diagrams';
```

## Finding what is in it

The CLI prints the kit's catalogs. Run these from the repository root:

```sh
pnpm deckster layouts --summary    # every layout: surface, title limit, slots and budgets
pnpm deckster charts               # charts and number figures: when to use each, props, example
pnpm deckster diagrams             # Flow, SequenceDiagram, Timeline, Layers, Cycle, Tree, Svg and their parts
pnpm deckster components           # Code, Terminal, Image, Video, Icon, Button, AppFrame, Live...
pnpm deckster icons --search rocket
```

Each takes `--json`. The first lines of `deckster layouts --summary`:

```console
default     surface default   title any
            One column of content under an accent rule, centred on the slide: a heading with a lead paragraph, or a heading with a short list.
            slots: body* heading/text/bullets/image/component 80 words 6 bullets
title       surface gradient  title <= 36
            The cover of a deck: the deck title set large on the bottom line, a one-line subtitle, and who is presenting and when.
            slots: body text 14 words; <Media> image
```

## Brand layouts

A brand may bring layouts of its own in `layouts.ts` (format in
[`@deckster/brand`](../brand/README.md#layouts)). The kit draws and describes them with no
component or contract per layout.

- **`BrandLayout`** (`src/layouts/brand-layout.tsx`) draws any brand layout from its tokens: a
  `Frame` with the layout's art behind it and one box for each region at the pixels the layout
  gives, on the full canvas. Title and text boxes step their text down until it fits the box;
  media boxes crop the picture in the brand's image treatment. The art replaces the surface's
  background layers unless the layout says `layers: 'over'`. `runtime.ts` registers one
  definition per layout of the deck's brand (`brandLayoutDefinitions`), after the kit's layouts.
- **Page chrome** follows the layout. The layout's `chrome` hides the logo, footer, progress bar
  or page number, or moves the page number into a box. A media box that reaches two edges meeting
  at a corner covers that corner, and `chrome-plan.ts` moves what the corner holds to the one
  across the slide at the same height; a photo on half the slide leaves the corners alone.

`@deckster/kit/catalog` exports the Node side:

| Export                                  | What it does                                                                                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `brandLayoutContract(layout, fallback)` | Derives a layout's contract from the layout and the contract of its fallback.                                                                                   |
| `checkBrandLayouts(layouts, catalog)`   | Returns `{ errors, warnings }`, each with a `path` into `layouts.ts`, a message and a fix. Used by the build and by `deckster brand check`.                     |
| `brandLayoutCatalog(brand, base)`       | The brand's layouts as a catalog with source `brand:<name>`, loaded after the kit's. It throws when `checkBrandLayouts` finds an error, so callers check first. |

A brand layout's contract is its fallback's, cut down to what the layout binds:

- Write ordinary MDX content only when a region binds the `body` slot. On a layout made from
  fields and named slots, fill those fields and wrap content in the named slot tags. The fallback
  supplies the slot descriptions and `accepts`. The schema has the fallback's fields that regions bind or `fields` lists, with
  the fallback's `required` flags, defaults and hints. A slide valid on the brand layout is valid
  on the fallback.
- Budgets are the fallback's, per slot, and the layout's own `budget` can only tighten them: each
  limit is the lower of the two. `maxLines` is refused on a slot that does not take code.
- The fallback's `checks` run on the slide's frontmatter with the defaults of the fields the layout
  does not take filled in. Its `variants` are kept when everything they refer to exists in the
  layout and dropped otherwise.
- The example is the fallback's, reduced to the bound fields and slots.
- The PPTX mapping comes from the layout's title and bound regions. For a two-column layout,
  bind each text column to its own slot. The [two-content export change](https://github.com/sandrinodm/deckster/pull/31)
  maps the first two qualifying body slots to distinct editable PowerPoint placeholders.

`checkBrandLayouts` reports as errors a name that is already a kit or engine layout, an unknown
fallback, a slot or field the fallback lacks or does not accept as text, one it requires that the
layout does not bind, a missing title the fallback requires and a budget on a slot no region
binds. Warnings are for a media region on a slot that takes no pictures and a text region on a
slot that takes only pictures. The brand package checks everything that needs only the brand
(boxes in the canvas, names that exist).

## Replacing a kit layout

A code layout in a brand or a deck may take the name of a kit layout and set `replaces: true` in
its contract. The kit supports that in four places:

- **`src/layouts/all-layouts.ts`** lists every kit layout definition in catalog order, and
  **`kitLayoutModule(name)`** (`@deckster/kit/catalog`) says where each one lives:
  `layouts/<name>-layout.tsx` exporting `<camelName>Layout` (`do-dont` is `doDontLayout`). The deck
  plugin uses both to generate `virtual:deck/kit-runtime` with every kit layout but the replaced
  ones, so a replaced layout's component and stylesheet are never loaded. `catalog.test.ts` holds
  the three lists (the catalog, `all-layouts.ts` and the modules) to each other.
- **`kitPlugin(layouts)`** (`@deckster/kit/plugin`, `src/kit-plugin.ts`) is the runtime plugin as a
  function of the layouts to register. The generated module calls it, then imports the layouts
  and `src/kit-styles.ts` (the stylesheets that belong to no single layout) in the order
  `runtime.ts` always had, so the cascade does not change. `runtime.ts` is the same thing with
  every layout, `kitPlugin(allLayouts)`.
- **`checkReplacement(original, replacement)`** (`src/layouts/replace-check.ts`) returns
  `{ errors, warnings, notes }`, each a `{ message, fix }`. Errors mean slides written for the
  kit layout would stop building: a field the replacement drops, narrows or leaves optional where
  the original requires it; a slot it drops, makes optional or narrows; the original's example or
  one of its `LIMIT_CASES` that the replacement rejects, or on which its schema or `checks` throws;
  a title required where the original's is optional, or the other way round. A dropped
  PowerPoint mapping is a warning. Every changed budget or title limit is a note: tighter limits
  are allowed, and lint then flags the slides over them. The build uses it for every layout that
  says `replaces: true`; `checkReplacedSlides` in `@deckster/vite-plugin` checks real slides.
- **Stylesheets do not depend on a layout that may not load.** The centred display alignment
  (`display-align.css`: the centred eyebrow between two rules and the cleared backdrop) applies to a
  frame that sets `data-kit-display-align` together with `data-align`, and the kit's `title`,
  `section`, `statement` and `image-reveal` set it, not their `data-layout` name, so a replacement
  gets those rules only by asking. The stat card styles are in `stat-cards.css`, shared by the stats
  layout and the `stat-row` chart, which set `data-kit-stat-cards` on their row of cards; a stat's
  figure and delta are styled by `StatValue` and `StatDelta` themselves
  (`foundation/stat-figure.css`), wherever they stand. The photo scrim (`.kit-image-scrim`) is in
  `image-scrim.css`, shared by the `image` layout and the `title` layout's full-bleed cover, and
  `<Image>` has its own frame and caption styles in `media/media.css`, so each still draws when the
  layout that used to supply them is replaced.

## Exports

| Import                              | Runs in | What it is                                                                                                                                                                                           | Used by                                  |
| ----------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `@deckster/kit`                     | browser | Components for TSX slides: `Step`, `Morph`, `Code`, `CodeMove`, `CodeStep`, `Terminal`, `Cmd`, `Out`, `Image`, `Video`, `Lottie`, `Icon`, `Button`, `Download`, `LinkCard`, `QR`, `AppFrame`, `Live` | slides                                   |
| `@deckster/kit/diagrams`            | browser | Diagram components and parts for TSX slides (`Flow`, `Node`, `Edge`, `Packet`, ...)                                                                                                                  | slides                                   |
| `@deckster/kit/runtime`             | browser | The runtime plugin with every kit layout: `kitPlugin(allLayouts)` and the kit's stylesheets. The deck plugin loads a generated copy instead (see Replacing a kit layout)                             | `@deckster/vite-plugin` (names it)       |
| `@deckster/kit/plugin`              | browser | `kitPlugin(layouts)`: the runtime plugin for the kit layouts it is given, with every MDX component and the page chrome, ending with the brand's own layouts                                          | `virtual:deck/kit-runtime`               |
| `@deckster/kit/catalog`             | Node    | The layout contracts, loaded by the build and `deckster layouts`; `brandLayoutContract`, `checkBrandLayouts` and `brandLayoutCatalog` for a brand's own; `checkReplacement` and `kitLayoutModule`    | `@deckster/vite-plugin`, `@deckster/cli` |
| `@deckster/kit/mdx`                 | Node    | The MDX extension: Shiki highlighting, media and icon resolution, prop checks, diagram checks and layout, typographic punctuation                                                                    | `@deckster/vite-plugin`                  |
| `@deckster/kit/vite`                | Node    | `kitVitePlugins()` (icons through `unplugin-icons`, CSV imports for charts) and `KIT_SCAN_ENTRY`                                                                                                     | `@deckster/vite-plugin`                  |
| `@deckster/kit/chart-catalog`       | Node    | What `deckster charts` prints and the numbers the `chart-*` lint rules use (`CHART_LIMITS`)                                                                                                          | `@deckster/cli`                          |
| `@deckster/kit/diagram-catalog`     | Node    | What `deckster diagrams` prints, with the limits the `diagram-*` rules share                                                                                                                         | `@deckster/cli`                          |
| `@deckster/kit/component-catalog`   | Node    | What `deckster components` prints                                                                                                                                                                    | `@deckster/cli`                          |
| `@deckster/kit/chart-spec`          | both    | `ChartSpec`, the versioned JSON every chart writes to `data-chart-spec`                                                                                                                              | `@deckster/export`                       |
| `@deckster/kit/diagram-description` | both    | The versioned JSON every diagram writes to `data-diagram-description`                                                                                                                                | `@deckster/export`                       |
| `@deckster/kit/layout-parts`        | browser | The parts a layout draws with: `Frame`, `Region`, `SlideHeader`, `FittedText`, `useFitLevel`, `TreatedMedia`, `useEnter`, `Step` and the rest of the list below                                      | the kit's layouts, code layouts          |
| `@deckster/kit/layout-fields`       | Node    | The frontmatter fields and hints a layout contract is built from: `EyebrowField`, `chromeField`, `textField`, `treatmentProps`, `DataField` and the rest of the list below                           | the kit's layouts, code layouts          |
| `@deckster/kit/eject-closure`       | Node    | Which files each kit layout needs when copied into a brand: `ejectClosures`, `catalogLayoutNames`, `findUnsafeCopies`, `PUBLIC_ENTRIES` (see Parts and fields for layouts)                           | `@deckster/cli`                          |
| `@deckster/kit/limit-cases`         | Node    | Each layout filled to its limits (`LIMIT_CASES`), and the `LimitCase` type a code layout's `limits.ts` is written against                                                                            | `@deckster/cli`, code layouts            |
| `@deckster/kit/icon-sets`           | Node    | `iconSetNames(set)`: the names an installed Iconify set has                                                                                                                                          | `deckster icons`                         |

Inside the package, imports use `#` paths (`#foundation/slide-parts.tsx`), as everywhere in the
workspace. Layouts import the building blocks from `#layout-parts.ts` and `#layout-fields.ts`.

## Page chrome

The kit renders named chrome in six positions spanning the top and bottom margins. Use a layout
contract's `role` to choose `cover`, `section`, `content` or `closing`. The default is
`content`. The `title`, `section`, `closing`, `image` and `image-reveal` contracts set
`defaultChrome: false`. Use the same property when authoring a code layout that hides regular
chrome by default.

Every slide accepts `chrome: true`, `chrome: false` and named overrides such as
`chrome: { page: false, classification: 'Draft' }`. Use deck `chrome` for role-specific text
or role lists. Required labels survive the slide-wide switch and move around bleeding media or
placed boxes when a clear position exists. The `chromeField` and `CHROME_HINT` exports are
deprecated and remain available to existing code layouts.

The quote, proof, bio and persona layouts use `personRole` for a person's title or affiliation.
Existing slides can still use the old attribution field for values outside the four slide roles.

## Parts and fields for layouts

Two modules hold what a layout is built from. The kit's own 64 layouts import everything below
from them (inside the package as `#layout-parts.ts` and `#layout-fields.ts`), so the API is
exercised by every layout and cannot rot, and a code layout in a brand or a deck imports the same
names from `@deckster/kit/layout-parts` and `@deckster/kit/layout-fields`.

**`@deckster/kit/layout-parts`** runs in the browser and loads the stylesheets of its parts:

- `Frame`, `Region`, `Eyebrow`, `SlideHeader`, `Footnote`, `FittedText`: the slide's frame with the
  brand's margins, safe area and backdrop, and the standard header and footnote;
- `useFitGroupWidth`, `useRenderOnFontLoad`, type `FitRung`, `useFitLevel`: the type and density
  steps for content that may not fit;
- `TreatedMedia`, `BrandLogo`, `smartPunctuation`: the brand's image treatments and logo, and
  typographic quotes and dashes;
- `StatValue`, `StatDelta`: stat figures that count up;
- `useEnter`, `enterProps`, `MAX_ENTER_ORDER`, type `EnterProps`, `Step`: entrance order and steps;
- `frontmatterAsset`, `frontmatterIcon`, type `IconComponent`, `TableLayoutContext`, type
  `TableLayoutSettings`, `useStillMotion`: the parts that share state with the rest of the kit. The
  registry that MDX slides fill with their pictures and icons, the table settings context and the
  reveal state each exist once, so a layout must use these exports and never a copy of them.

**`@deckster/kit/layout-fields`** runs in plain Node, because contracts are loaded by the build and
the CLI: it imports no React, no stylesheet and no `.tsx` file (a test holds it to that). It holds
`EyebrowField`, `EYEBROW_HINT`, `chromeField`, `CHROME_HINT`, `TreatmentField`, `TREATMENT_HINT`,
`treatmentProps`, `textField`, `CONTEXT_MAX_WORDS`, `IconNameField`, `FocalField`, `FOCAL_HINT`,
`RevealField`, `REVEAL_HINT`, `ContactItem`, type `ContactEntry`, `contactsHint`, `currentProblems`,
`AlignField`, `alignHint`, `DataField` and `DATA_HINT`.

**What is promised.** Both lists are covered by an API test (`src/layout-api.test.ts`), which holds
the exported names, their signatures and what each schema accepts in the committed
`src/layout-*.snapshot.txt` files. A change to one of them fails the test until the snapshot is
updated on purpose (`pnpm exec vp test run src/layout-api.test.ts -u`), so it shows up in review.
Adding a name is a minor change, and removing or renaming one, or changing a signature or what a
field accepts, is a breaking one. Anything not in the lists (`Portrait`, `Marks`, `Badge`, the
helpers under `src/foundation`) is private and may change at any time.

**What "fully custom" means.** A layout built on `layout-parts` changes when the kit changes `Frame`
or `FittedText`, within the semver promise above. An author who wants nothing to move under them
can skip the parts and write plain React and CSS: every tool still works as long as the layout's
DOM follows the rules the build, the lint and the export read.

**Ejecting a kit layout** copies its files and the private helpers it needs, and points every import
of a public name at these modules. `src/layouts/eject-closure.ts` computes that for the CLI: for each
layout in the catalog, the files it owns, the imports that become package imports, the modules to
copy and the stylesheets. It reads source text only, so it runs in Node. `eject-closure.test.ts`
holds the rule that makes ejecting every layout possible: no layout's closure copies a module that
keeps state shared with the kit (the contexts and the frontmatter registry above), nor any module
that creates a React context or keeps module-level `Map`, `Set` or `let` state that other kit code
also imports, unless the module is listed as safe in `SAFE_STATE_MODULES` with the reason. If that
test fails after a change, export the module's public part from `layout-parts.ts`, or keep the state
out of the layout's imports.

## Source layout

| Folder                                | Contents                                                                                                                                                                                                       |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/foundation`                      | What every layout builds on: `Frame`, `Region`, `SlideHeader`, `Footnote`, `Portrait`, `TreatedMedia`, `FrontmatterPicture`, `MonoMark`, `useFitLevel`, `useDensity`, the `kit-prose` and `kit-type-*` classes |
| `src/layouts`                         | One contract, one component and one stylesheet per layout, plus `all-layouts.ts`, `replace-check.ts`, `eject-closure.ts` and `limit-cases.ts`                                                                  |
| `src/charts`                          | Chart and figure components, each a pure planner drawn by `SceneSvg` inside `ChartFrame`                                                                                                                       |
| `src/diagrams`                        | Diagram components, loaded lazily through `lazy-diagrams.tsx`, and their remark plugins                                                                                                                        |
| `src/code`                            | `Code`, `CodeMove`, `CodeStep`, `Terminal`, Shiki themes with `--brand-code-*` colors                                                                                                                          |
| `src/media`, `src/icons`, `src/links` | `Image`, `Video`, `Lottie`, `Icon`, `Link`, `Button`, `Download`, `LinkCard`, `QR`                                                                                                                             |
| `src/apps`                            | `AppFrame` and `Live`, which host mini apps over `@deckster/app-bridge`                                                                                                                                        |
| `src/chrome`, `src/motion`            | The page chrome the brand describes, and the motion: the slide transitions, `Morph`, the slide entrance, the animated `Step` (its `effect`s and `focus`) and the count-up of stat figures                      |
| `src/mdx`                             | The remark plugins behind `@deckster/kit/mdx` and path resolution (`deck-path.ts`)                                                                                                                             |
| `src/components`                      | The component catalog and `checkComponentProps`                                                                                                                                                                |

## Rules for changing the kit

These are the ones a change most often breaks. [docs/design.md](../../docs/design.md) explains
the design decisions behind them.

- A layout is three files: `<name>-layout.contract.ts` (`defineLayoutContract`, listed in
  `catalog.ts`), `<name>-layout.tsx` (`defineLayout`, registered in `runtime.ts`) and
  `<name>-layout.css`. `catalog.test.ts` fails when the two lists differ, and the component must
  also be listed in `all-layouts.ts` (and be the export `kitLayoutModule` names), which is what
  `runtime.ts` and the generated `virtual:deck/kit-runtime` register. Contracts are loaded in Node:
  no JSX, no browser code, and the component imports its contract only as a type.
- A layout's stylesheet must not rely on another layout's stylesheet being loaded: a code layout may
  replace that layout, and its CSS is then never imported. Put what two layouts share in a
  stylesheet of its own (`stat-cards.css`, `display-align.css`) and key every rule on a
  `data-kit-<stylesheet>` attribute the layout sets (with `:where()` when it must add no
  specificity), not on a layout's name or on classes alone. `deckster layouts eject` renames that
  attribute in an ejected copy, so the kit's rules never reach it, and reports a rule keyed on
  neither the attribute nor a class only the layouts use.
- Budgets count content (`maxWords`, `maxBullets`, and `maxLines` only for code), never the room
  it takes. Whether text fits a brand is for the overflow rules.
- When you change a limit or a layout, add or update its worst case in
  `src/layouts/limit-cases.ts`. The CLI's stress test lints those cases in three brands at the
  limit (no errors) and one word over (the same `content-budget` findings in each). Its filler
  uses long words and long names on purpose; change the limit or the design, never the filler.
- Every value comes from brand custom properties and every measurement from layout geometry,
  never from transformed boxes. Layouts that fit content to the room pick a level with
  `useFitLevel` and keep it in React state, never by editing the DOM.
- Text over a photo belongs to the `image` layout, on a scrim, or to the cover with
  `picture: full`, which uses the same scrim. Do not place text over a picture by hand.
- Each chart, diagram and component has a catalog entry, and tests hold the registered
  components, their props types and the catalogs to each other (`chart-forms.test.ts`,
  `chart-catalog.test.ts`, `diagram-catalog.test.ts`, `component-catalog.test.tsx`). Adding a
  prop means adding it to the catalog too: the build and the components reject names the catalog
  does not list.
- Charts and diagrams write `data-chart-spec` and `data-diagram-description`. `@deckster/export`
  reads them to draw native PPTX shapes, so add fields; do not rename or remove them.
- Motion takes every duration and easing from the brand's motion tokens (`--brand-duration-*`,
  `--brand-ease-*`, only the names `MOTION_DURATION_NAMES` and `MOTION_EASING_NAMES` in
  `@deckster/brand` guarantee; `src/motion/motion-tokens.test.ts` holds the kit to them). It
  shows its end state, with nothing receded or counting, in static mode, in `SlideView` copies
  (`useStillMotion`) and, apart from fades and colors, for reduced motion. Hidden content keeps
  its space and leaves the accessibility tree; a counting number keeps its final value in the
  layout and in the accessibility tree.
- Components and everything else that runs in the browser are plain React. Effect appears only
  in Node-side code: the remark plugins and the contracts' frontmatter `Schema`.

## Tests

Unit tests sit beside the code. `vite.config.ts` stubs the brand's virtual modules, which only
the deck Vite plugin serves:

```sh
cd packages/kit
pnpm exec vp test run                          # all of them
pnpm exec vp test run src/catalog.test.ts      # one file
```

The browser suite (`e2e/`) renders the `exemplars` fixture deck in Chromium at 1920x1080, once in
`default` (port 5331) and once in `nocturne` (5332). Install the browser once with
`pnpm --dir packages/engine exec e2e-web install chromium`, then:

```sh
cd packages/kit
pnpm e2e                    # both files
pnpm e2e layouts.e2e.ts     # one file
```

Much of the kit is tested from other packages, against real decks:

| Test                                                                   | Where                      | What it holds                                                                          |
| ---------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| `src/lint/budget-limits.test.ts`                                       | `packages/cli`             | `limit-cases.ts` in default, nocturne and `wide-sans` (drives Chromium, so it is slow) |
| `src/layouts/published-limits.test.ts`                                 | `packages/cli`             | the limits the build and lint enforce match `deckster layouts --json`                  |
| `src/lint/layout-probes.test.ts`                                       | `packages/cli`             | lints `packages/cli/fixtures/decks/layout-probes`, the cases reviews found broken      |
| `charts.e2e.ts`, `diagrams.e2e.ts`, `components.e2e.ts`, `apps.e2e.ts` | `packages/vite-plugin/e2e` | the `data-stories`, `diagrams-demo`, `components` and `apps-demo` fixture decks        |

The test decks in [`decks`](../../decks/README.md) show each layout and component in use, and
the [`lookbook`](../../decks/lookbook/README.md) shows all of them in one talk. After changing a
layout, lint and shoot its deck in both brands with `pnpm deck`:

```sh
pnpm --dir ../.. deckster lint layouts
pnpm --dir ../.. deckster shot layouts                     # the deck's own brand, default
pnpm --dir ../.. deckster shot layouts --brand nocturne    # .deck/shots/layouts@nocturne/
```

From the repository root it is `pnpm deckster lint layouts`.

`ffmpeg` on `PATH` is optional: with it, a local GIF becomes a looping video; without it the GIF
stays an image and the build warns `media-gif`.
