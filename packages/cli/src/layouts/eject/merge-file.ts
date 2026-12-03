import { lineEdits, splitLines, type LineEdit } from '#layouts/eject/unified-diff.ts';

/**
 * One file's three-way merge, with absent files represented by undefined.
 */
export type FileMerge = {
  /**
   * The merged file, including markers on conflicts, or undefined for a deletion.
   */
  readonly text: string | undefined;

  /**
   * Whether the two sides disagree on any shared range.
   */
  readonly conflict: boolean;
};

/**
 * The start of a conflict block written by this merge.
 */
const OURS_MARKER = '<<<<<<< ours\n';

/**
 * A base edit tagged with the side that made it.
 */
type SideEdit = LineEdit & {
  /**
   * Whether the patch came from the workspace.
   */
  readonly ours: boolean;
};

/**
 * Merges the workspace and kit changes since eject. Edits to disjoint base lines commute. An
 * insertion at an edited range's boundary can duplicate lines included in the replacement.
 * Competing insertions or ambiguous boundary edits conflict, as do file deletion and modification.
 */
export function mergeFile(
  base: string | undefined,
  ours: string | undefined,
  kit: string | undefined,
): FileMerge {
  if (kit === base || ours === kit) {
    return { text: ours, conflict: false };
  }

  if (ours === base) {
    return { text: kit, conflict: false };
  }

  if (ours !== undefined && splitLines(ours).includes(OURS_MARKER)) {
    return { text: ours, conflict: true };
  }

  if (base === undefined || ours === undefined || kit === undefined) {
    return { text: markConflict(ours ?? '', kit ?? ''), conflict: true };
  }

  return mergeEdits(splitLines(base), ours, kit);
}

/**
 * Groups connected overlapping edits and emits both sides only where they differ.
 */
function mergeEdits(base: readonly string[], ours: string, kit: string): FileMerge {
  const edits = [
    ...lineEdits(base, ours).map((edit) => ({ ...edit, ours: true })),
    ...lineEdits(base, kit).map((edit) => ({ ...edit, ours: false })),
  ].sort((left, right) => left.from - right.from || left.to - right.to);
  const fragments: string[] = [];
  let cursor = 0;
  let conflict = false;
  for (const group of overlapGroups(edits)) {
    const [first] = group;
    if (first === undefined) {
      continue;
    }

    const { from } = first;
    const to = group.reduce((end, edit) => Math.max(end, edit.to), first.to);
    fragments.push(base.slice(cursor, from).join(''));
    const ourEdits = group.filter((edit) => edit.ours);
    const kitEdits = group.filter((edit) => !edit.ours);
    if (ourEdits.length === 0 || kitEdits.length === 0) {
      fragments.push(applyEdits(base, group, from, to));
    } else {
      const current = applyEdits(base, ourEdits, from, to);
      const incoming = applyEdits(base, kitEdits, from, to);
      const merged = current === incoming ? current : mergeBoundaryEdits(base, group, from, to);
      if (merged !== undefined) {
        fragments.push(merged);
      } else {
        fragments.push(markConflict(current, incoming));
        conflict = true;
      }
    }

    cursor = to;
  }

  fragments.push(base.slice(cursor).join(''));
  return { text: fragments.join(''), conflict };
}

/**
 * Finds disjoint groups of edits in base order. A group can connect through either side.
 */
function overlapGroups(edits: readonly SideEdit[]): SideEdit[][] {
  const groups: SideEdit[][] = [];
  let group: SideEdit[] = [];
  let end = 0;
  for (const edit of edits) {
    const adjacent = edit.from === end && (edit.to === end || group.at(-1)?.from === end);
    if (group.length > 0 && (edit.from < end || adjacent)) {
      group.push(edit);
      end = Math.max(end, edit.to);
      continue;
    }

    group = [edit];
    groups.push(group);
    end = edit.to;
  }

  return groups;
}

/**
 * Resolves insertions touching otherwise disjoint replacements. An insertion already present at
 * exactly one neighboring edge is redundant. Interleaved or competing edits need a decision.
 */
function mergeBoundaryEdits(
  base: readonly string[],
  group: readonly SideEdit[],
  from: number,
  to: number,
): string | undefined {
  const replacements = group.filter((edit) => edit.from < edit.to);
  const insertions = group.filter((edit) => edit.from === edit.to);
  if (replacements.length === 0 || insertions.length === 0) {
    return undefined;
  }

  for (const [index, edit] of replacements.entries()) {
    const previous = replacements[index - 1];
    if (previous !== undefined && edit.from < previous.to) {
      return undefined;
    }
  }

  const redundant = new Set<SideEdit>();
  const positions = new Set<number>();
  for (const insertion of insertions) {
    if (positions.has(insertion.from)) {
      return undefined;
    }

    positions.add(insertion.from);
    const neighbors = replacements.filter(
      (edit) => edit.from <= insertion.from && insertion.from <= edit.to,
    );
    const relations = neighbors.map((edit) => boundaryRelation(insertion, edit));
    const matches = relations.filter((relation) => relation === 'matched').length;
    if (matches > 1 || relations.includes('ambiguous')) {
      return undefined;
    }

    if (matches === 1) {
      redundant.add(insertion);
    }
  }

  const merged = group.filter((edit) => !redundant.has(edit));
  return applyEdits(base, merged, from, to);
}

/**
 * An insertion can be part of a replacement's edge, or independent when the replacement adds no
 * lines and shares no lines with the insertion. An insertion inside a replacement is ambiguous.
 */
function boundaryRelation(
  insertion: SideEdit,
  replacement: SideEdit,
): 'matched' | 'independent' | 'ambiguous' {
  const atStart = insertion.from === replacement.from;
  if (!atStart && insertion.from !== replacement.to) {
    return 'ambiguous';
  }

  const count = insertion.lines.length;
  const edge = atStart ? replacement.lines.slice(0, count) : replacement.lines.slice(-count);
  if (edge.length === count && edge.every((line, index) => line === insertion.lines[index])) {
    return 'matched';
  }

  const hasExtraLines = replacement.lines.length > replacement.to - replacement.from;
  const sharesLines = insertion.lines.some((line) => replacement.lines.includes(line));
  return hasExtraLines || sharesLines ? 'ambiguous' : 'independent';
}

/**
 * Reconstructs one side's text for the base segment covered by a group.
 */
function applyEdits(
  base: readonly string[],
  edits: readonly LineEdit[],
  from: number,
  to: number,
): string {
  const fragments: string[] = [];
  let cursor = from;
  for (const edit of edits) {
    fragments.push(base.slice(cursor, edit.from).join(''), edit.lines.join(''));
    cursor = edit.to;
  }

  fragments.push(base.slice(cursor, to).join(''));
  return fragments.join('');
}

/**
 * Writes marker lines even if a side's last line did not end in a newline.
 */
function markConflict(ours: string, kit: string): string {
  return `${OURS_MARKER}${terminated(ours)}=======\n${terminated(kit)}>>>>>>> kit\n`;
}

/**
 * Ends a nonempty fragment on a line boundary for the next marker.
 */
function terminated(text: string): string {
  return text === '' || text.endsWith('\n') ? text : `${text}\n`;
}
