import { describe, expect, it } from 'vite-plus/test';

import { mergeFile } from '#layouts/eject/merge-file.ts';

describe('mergeFile', () => {
  it('merges disjoint edits including adjacent changes and boundary insertions', () => {
    expect(
      mergeFile(
        'first\nsecond\nthird\n',
        'ours\nsecond\nbefore third\nthird\n',
        'first\nkit\nthird\n',
      ),
    ).toEqual({ text: 'ours\nkit\nbefore third\nthird\n', conflict: false });
  });

  it('keeps independent edits around a conflict and marks only its shared range', () => {
    const base = 'first\nsecond\nthird\n';
    const merged = mergeFile(base, 'ours\nsecond\nthird\nend\n', 'kit\nsecond\nnew\n');
    expect(merged).toEqual({
      text: '<<<<<<< ours\nours\n=======\nkit\n>>>>>>> kit\nsecond\nnew\nend\n',
      conflict: true,
    });
    expect(mergeFile(base, merged.text, 'kit\nsecond\nnew\n')).toEqual(merged);
  });

  it('handles additions, deletions and edits without final newlines', () => {
    expect(mergeFile(undefined, undefined, 'new')).toEqual({ text: 'new', conflict: false });
    expect(mergeFile('old', 'old', undefined)).toEqual({ text: undefined, conflict: false });
    expect(mergeFile('old', undefined, 'new')).toEqual({
      text: '<<<<<<< ours\n=======\nnew\n>>>>>>> kit\n',
      conflict: true,
    });
    expect(mergeFile(undefined, '', 'new').conflict).toBe(true);
  });

  it('coalesces matching insertions and flags different insertions at the same place', () => {
    expect(mergeFile('base\n', 'new\nbase\nours\n', 'new\nbase\n')).toEqual({
      text: 'new\nbase\nours\n',
      conflict: false,
    });
    expect(mergeFile('base\n', 'ours\nbase\n', 'kit\nbase\n').conflict).toBe(true);
  });

  it('coalesces identical lines at the start and end of an adjacent replacement', () => {
    const base = 'export const limit = 10;\n';
    const changed = 'export const limit = 12;\n';
    const line = 'import { helper } from "./helper.ts";\n';
    expect(mergeFile(base, line + changed, line + base)).toEqual({
      text: line + changed,
      conflict: false,
    });
    expect(mergeFile(base, base + line, changed + line)).toEqual({
      text: changed + line,
      conflict: false,
    });
    const end = 'export { helper };\n';
    expect(mergeFile(base, line + changed + end, line + base + end)).toEqual({
      text: line + changed + end,
      conflict: false,
    });
  });

  it('reports an ambiguous boundary where the replacement and insertion add different lines', () => {
    expect(mergeFile('base\n', 'ours\nchanged\n', 'kit\nbase\n').conflict).toBe(true);
  });
});
