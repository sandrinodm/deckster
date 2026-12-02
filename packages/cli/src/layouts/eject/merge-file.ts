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
 * insertion at an edited range's boundary is independent of that range, but competing insertions at
 * the same point conflict. A deletion and a modification of the file also conflict.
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
      if (current === incoming) {
        fragments.push(current);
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
  let start = 0;
  let end = 0;
  for (const edit of edits) {
    const bothInsert = start === end && edit.from === start && edit.to === start;
    if (group.length > 0 && (edit.from < end || bothInsert)) {
      group.push(edit);
      end = Math.max(end, edit.to);
      continue;
    }

    group = [edit];
    groups.push(group);
    start = edit.from;
    end = edit.to;
  }

  return groups;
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
