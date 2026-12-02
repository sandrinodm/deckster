import { DEFAULT_BRAND } from '@deckster/brand';

/**
 * The text `deckster brand --help` prints.
 */
export const HELP = `Usage: deckster brand [name] [--json]
       deckster brand check <name> [--json]
       deckster brand add <source> [--force] [--allow-code [--yes]] [--json]

Prints a brand's resolved tokens, validates a brand without rendering a deck, or adds a brand
from a git repository.

  deckster brand [name]        A summary of brands/<name>: families, type scale, spacing, each
                           surface's roles, with the small-text color of a role that reaches only
                           3:1, the diagram look (edges, groups, labels, geometry, text and kind
                           mappings) and every diagram card with its colors on the default
                           surface. Default: "${DEFAULT_BRAND}". With --json, every resolved token:
                           palette, surfaces (roles, text colors, backdrop, background layers,
                           code, diagram, diagramCards, data with the chart plate, charts,
                           shadows), gradients, typography, shape, spacing, logo, chrome, motion,
                           data, charts and diagram. diagram includes align, edges, groups, labels,
                           nodes, notes, kinds and cards. Cards gives geometry and typography
                           by name, the five standard cards first, with titleOwn (the brand wrote
                           the title type, on the card or its default card); a surface's
                           diagramCards holds each card's colors and shadow there, after any
                           recoloring the surface writes, with nodeFill (the fill is that
                           surface's diagram node color). Colors are hex, sizes canvas px.
                           It also prints the number and names of the brand's own layouts
                           (brands/<name>/layouts.ts) and of its code layouts
                           (brands/<name>/layouts/<layout>/), each one that replaces a kit layout
                           marked, as "title (replaces the kit's title)". With --json, layouts
                           has each layout with its defaults filled in.
  deckster brand check <name>  Loads and validates brands/<name> and prints every error and warning
                           with its field and fix. This includes its layouts: each must name a
                           kit, engine or code layout as its fallback, bind only slots and fields that
                           layout has, bind every one it requires, and not clash with a kit
                           layout's name. It also loads its code layouts' contracts and reports
                           each problem (a missing file, a name that differs from the folder, a
                           contract that throws or is invalid, a name already taken) as an error
                           under the layout's file, with the problem id. A code layout that
                           replaces a kit layout (replaces: true) is also checked against the
                           slides of every deck on the brand that use that layout; a slide that
                           no longer fits is an error. A replacement without the kit layout's
                           PowerPoint mapping is a warning, and a budget or title limit that
                           differs from the kit layout's is a note. Exits with 1 when it has
                           errors.
  deckster brand add <source>  Copies a brand folder from a git repository into brands/<name>, named
                           by the brand's \`name\`. <source> is gh:owner/repo/<folder>#<ref>
                           (over https), a GitHub link (https://github.com/owner/repo/tree/<ref>/
                           <folder>), or any https or ssh address with the folder after //, such
                           as git@github.com:owner/repo.git//brands/acme#v2. Without #<ref>, the
                           default branch. It runs your git, so your credential helper, SSH key
                           and url.<base>.insteadOf rules apply. brand.ts and layouts.ts are read
                           as data. By default the installer copies brand.ts, layouts.ts, images,
                           fonts and documents, then checks them in staging. A code layout
                           (a folder layouts/<name>/ with a contract.ts or layout.tsx) is left out
                           whole, its README and images too; a data layout in layouts.ts that falls
                           back to one is added with a warning, and slides that use a code layout
                           fail until it is installed. It writes brands/<name>/.deckster-source.json
                           with the source, the commit, the names of the code layouts left out and
                           the allowCode choice. It prints the font installation commands to
                           run next (pnpm install in this
                           repository, or npm install for missing fonts), then deckster brand check,
                           which checks what needs the fonts. Each git step that uses the
                           network may take up to 2 minutes.

Options:
  --json        For check: { brand, file, ok, errors, warnings }, each problem { path, message,
                fix, file }, and a code layout's also { code, layout } (its problem id, such as
                layout-load-failed, and the layout's folder name). The warnings of a code layout
                also have level: "warning" (layout-replace-pptx) or "note" (layout-replace-budget).
                For add: { ok, brand, dir, source, commit, replaced, files, written,
                skipped: [{ path, reason }], codeLayoutsSkipped, allowCode, fonts: [{ name, version,
                installed }], warnings, next }. written lists .deckster-source.json and, in the
                repository checkout, package.json and tsconfig.json. codeLayoutsSkipped is the
                sorted names of the code layouts left out. A failure prints
                { ok: false, error: { type, message } }.
  --allow-code  For add: print the fetched commit and each eligible layout file with its byte size,
                ask for consent, then validate the selected code in staging. Copies .ts, .tsx and
                .css under layouts/<layout>/ and layouts/_shared/.
  --yes         For add --allow-code: confirm trust without a terminal prompt. The file list and
                prompt go to stderr, including with --json.
  --force       For add: replace a brand of the same name the workspace already has.
  -h, --help    Show this help.`;
