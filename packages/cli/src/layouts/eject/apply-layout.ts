import type { PlatformError } from 'effect/PlatformError';

import { Effect, FileSystem, type Scope } from 'effect';
import path from 'node:path';

import type { EjectedLayout } from '#layouts/eject/eject-transform.ts';

import { cliError, fileSystemError, type CliError, type FileSystemError } from '#cli-error.ts';
import { checkWriteTargets, displayPath, type OwnerFolder } from '#layouts/eject/eject-owner.ts';
import { SHARED_DIR } from '#layouts/eject/eject-transform.ts';
import { mergeFile } from '#layouts/eject/merge-file.ts';
import {
  isProvenancePath,
  PROVENANCE_DIR,
  PROVENANCE_FILE,
  provenanceFiles,
  provenancePaths,
  type StoredProvenance,
} from '#layouts/eject/provenance.ts';

/**
 * Source files the eject transform can write into a layout or its shared directory.
 */
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.css']);

/**
 * Existing files keep their normal permissions when atomically replaced.
 */
const PERMISSION_BITS = 0o777;

/**
 * Windows line breaks, normalized when comparing a workspace file with its snapshot.
 */
const CRLF = /\r\n/gu;

/**
 * How to retry an I/O failure during apply.
 */
const WRITE_FIX = 'Check that the layout folder is writable, then run layouts diff again.';

/**
 * One working file in an apply report.
 */
type ApplyFile = {
  /**
   * The path as eject.json records it.
   */
  readonly path: string;

  /**
   * The effect of the merge on this file. Retained helpers are still used by a sibling layout.
   */
  readonly status: 'unchanged' | 'updated' | 'added' | 'removed' | 'retained' | 'conflict';
};

/**
 * The plan and outcome of an apply or its read-only preview.
 */
export type LayoutApply = {
  /**
   * Whether the operation was a preview.
   */
  readonly dryRun: boolean;

  /**
   * Whether the workspace and baseline were successfully brought up to date.
   */
  readonly applied: boolean;

  /**
   * The planned workspace changes, including conflicts.
   */
  readonly files: readonly ApplyFile[];

  /**
   * The files requiring manual resolution, by provenance path.
   */
  readonly conflicts: readonly string[];
};

/**
 * A file to replace or remove, with its previous content for concurrent-change detection and
 * rollback. Undefined means the file does not exist.
 */
type Mutation = {
  /**
   * The absolute path.
   */
  readonly target: string;

  /**
   * The text expected on disk before writing.
   */
  readonly before: string | undefined;

  /**
   * The text to write.
   */
  readonly after: string | undefined;

  /**
   * The original file's permissions, or undefined for a new file.
   */
  readonly mode: number | undefined;
};

/**
 * The validated location and verified inputs to an apply.
 */
type ApplyOptions = {
  /**
   * The absolute workspace root, for diagnostics.
   */
  readonly root: string;

  /**
   * The brand or deck whose layout is being updated.
   */
  readonly owner: OwnerFolder;

  /**
   * The absolute folder of the ejected layout.
   */
  readonly dir: string;

  /**
   * The ejected snapshot, with hashes already checked.
   */
  readonly stored: StoredProvenance;

  /**
   * The output of retargeting the current kit layout.
   */
  readonly today: EjectedLayout;

  /**
   * The CLI version supplying today's kit.
   */
  readonly version: string;

  /**
   * Whether to leave the workspace untouched.
   */
  readonly dryRun: boolean;
};

/**
 * Plans a three-way merge and applies it with the provenance record written last. If any file
 * conflicts, only the conflict markers are published. Corrupt baselines and unsafe paths fail
 * before writing. A failed write rolls back files published earlier in this invocation.
 */
export const applyLayout = Effect.fn('applyLayout')(function* (
  options: ApplyOptions,
): Effect.fn.Return<LayoutApply, CliError | FileSystemError, FileSystem.FileSystem> {
  const { stored, today, root, owner, dryRun } = options;
  if (stored.changed.length > 0) {
    return yield* cliError(
      `Restore the changed .eject/ snapshots before applying: ${stored.changed.join(', ')}.`,
    );
  }

  if (today.problems.length > 0) {
    return yield* cliError(
      `The kit layout cannot be applied until it ejects cleanly:\n${today.problems.join('\n')}`,
    );
  }

  const kit = provenancePaths(today);
  const base = stored.files;
  const paths = [...new Set([...Object.keys(base), ...Object.keys(kit)])].sort();
  const invalidPath = paths.find((file) => !isMergePath(file));
  if (invalidPath !== undefined) {
    return yield* cliError(
      `Cannot apply an eject record tracking "${invalidPath}": expected a layout source file.`,
    );
  }

  const files = yield* Effect.forEach(paths, (file) =>
    planFile(options, file, base[file], kit[file]),
  );
  const conflicts = files
    .filter(({ report }) => report.status === 'conflict')
    .map(({ report }) => report.path);
  const clean = conflicts.length === 0;
  if (clean) {
    const snapshots = yield* planSnapshots(options, paths);
    if (!dryRun) {
      yield* publish(root, owner, [...files.flatMap(itemMutation), ...snapshots]);
    }
  } else if (!dryRun) {
    const marked = files.filter(({ report }) => report.status === 'conflict');
    yield* publish(root, owner, marked.flatMap(itemMutation));
  }

  return { dryRun, applied: clean && !dryRun, files: files.map(({ report }) => report), conflicts };
});

/**
 * Whether a snapshot path is one the eject transform could have written.
 */
function isMergePath(file: string): boolean {
  return (
    isProvenancePath(file) &&
    !path.posix.basename(file).startsWith('.') &&
    SOURCE_EXTENSIONS.has(path.extname(file))
  );
}

/**
 * The output of considering one workspace path.
 */
type PlannedFile = {
  /**
   * What the operation reports for the file.
   */
  readonly report: ApplyFile;

  /**
   * The write or deletion when it would change the file.
   */
  readonly mutation?: Mutation;
};

/**
 * Computes a workspace file's merge after refusing symbolic links and special files.
 */
const planFile = Effect.fn('planWorkspaceMerge')(function* (
  options: ApplyOptions,
  file: string,
  base: string | undefined,
  kit: string | undefined,
): Effect.fn.Return<PlannedFile, CliError | FileSystemError, FileSystem.FileSystem> {
  const { root, owner, dir } = options;
  const shared = file.startsWith(`${SHARED_DIR}/`);
  const target = path.join(shared ? owner.layoutsDir : dir, file);
  yield* checkWriteTargets(root, owner, [target]);
  const current = yield* readRegular(root, target);
  if (shared && kit === undefined && current.text !== undefined) {
    const used = yield* sharedFileInUse(owner.layoutsDir, dir, file);
    if (used) {
      return { report: { path: file, status: 'retained' } };
    }
  }

  const ours = current.text?.replace(CRLF, '\n');
  const merge = mergeFile(base, ours, kit);
  const status = merge.conflict ? 'conflict' : updateStatus(ours, merge.text);
  const after =
    current.text?.includes('\r\n') === true ? merge.text?.replaceAll('\n', '\r\n') : merge.text;
  const report: ApplyFile = { path: file, status };
  if (after === current.text || status === 'unchanged') {
    return { report };
  }

  return { report, mutation: { target, before: current.text, after, mode: current.mode } };
});

/**
 * Describes a clean workspace change.
 */
function updateStatus(before: string | undefined, after: string | undefined): ApplyFile['status'] {
  if (before === after) {
    return 'unchanged';
  }

  if (before === undefined) {
    return 'added';
  }

  return after === undefined ? 'removed' : 'updated';
}

/**
 * Returns a file mutation as a flat-map result.
 */
function itemMutation(item: PlannedFile): readonly Mutation[] {
  return item.mutation === undefined ? [] : [item.mutation];
}

/**
 * Plans to advance verified snapshots to the upstream version. The baseline uses kit contents even
 * when the working file also keeps local edits.
 */
const planSnapshots = Effect.fn('planEjectSnapshots')(function* (
  options: ApplyOptions,
  paths: readonly string[],
): Effect.fn.Return<Mutation[], CliError | FileSystemError, FileSystem.FileSystem> {
  const { root, owner, today, version, dir, stored } = options;
  const snapshot = provenanceFiles(today, version);
  const mutations: Mutation[] = [];
  for (const file of [...paths, PROVENANCE_FILE]) {
    const target = path.join(dir, PROVENANCE_DIR, file);
    yield* checkWriteTargets(root, owner, [target]);
    const current = yield* readRegular(root, target);
    const unchanged =
      file === PROVENANCE_FILE
        ? current.text === stored.recordText
        : current.text?.replace(CRLF, '\n') === stored.files[file];
    if (!unchanged) {
      return yield* changedDuringApply(root, target);
    }

    if (current.text !== snapshot[file]) {
      mutations.push({ target, before: current.text, after: snapshot[file], mode: current.mode });
    }
  }

  return mutations;
});

/**
 * Checks other layout and shared sources for references before deleting a shared helper. Treats a
 * matching name in source or another baseline as use, including extensionless imports.
 */
const sharedFileInUse = Effect.fn('sharedFileInUse')(function* (
  layouts: string,
  own: string,
  file: string,
): Effect.fn.Return<boolean, FileSystemError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const basename = path.posix.basename(file);
  const stem = path.basename(basename, path.extname(basename));
  const names = yield* fs
    .readDirectory(layouts)
    .pipe(Effect.mapError((error) => fileSystemError('list', layouts, error, WRITE_FIX)));
  for (const name of names) {
    const dir = path.join(layouts, name);
    if (dir !== own && !name.startsWith('.') && (yield* refersToHelper(dir, stem, basename))) {
      return true;
    }
  }

  return false;
});

/**
 * Looks for an import or snapshot reference in a layout directory without following links.
 */
const refersToHelper = Effect.fn('refersToHelper')(function* (
  dir: string,
  stem: string,
  basename: string,
): Effect.fn.Return<boolean, FileSystemError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const pending = [dir];
  while (pending.length > 0) {
    const target = pending.pop();
    if (target === undefined) {
      break;
    }

    const info = yield* fileInfo(target);
    if (info?.type === 'Directory') {
      const entries = yield* fs
        .readDirectory(target)
        .pipe(Effect.mapError((error) => fileSystemError('list', target, error, WRITE_FIX)));
      pending.push(
        ...entries
          .filter((entry) => entry === PROVENANCE_DIR || !entry.startsWith('.'))
          .map((entry) => path.join(target, entry)),
      );
      continue;
    }

    const name = path.basename(target);
    const candidate = name === PROVENANCE_FILE || SOURCE_EXTENSIONS.has(path.extname(name));
    if (info?.type !== 'File' || !candidate || name === basename) {
      continue;
    }

    const text = yield* readText(target);
    if (text.includes(basename) || text.includes(`/${stem}'`) || text.includes(`/${stem}"`)) {
      return true;
    }
  }

  return false;
});

/**
 * Reads file metadata without following the last path segment. A missing file is expected.
 */
const fileInfo = Effect.fn('applyFileInfo')(function* (
  target: string,
): Effect.fn.Return<FileSystem.File.Info | undefined, FileSystemError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.lstat(target).pipe(
    Effect.catch((error) => {
      if (error.reason._tag === 'NotFound') {
        return Effect.succeed(undefined);
      }

      return Effect.fail(fileSystemError('look at', target, error, WRITE_FIX));
    }),
  );
});

/**
 * Reads a preflighted regular text file or the absence of one.
 */
const readRegular = Effect.fn('readApplyFile')(function* (
  root: string,
  target: string,
): Effect.fn.Return<
  { text: string | undefined; mode: number | undefined },
  CliError | FileSystemError,
  FileSystem.FileSystem
> {
  const info = yield* fileInfo(target);
  if (info === undefined) {
    return { text: undefined, mode: undefined };
  }

  if (info.type !== 'File') {
    return yield* cliError(`${displayPath(root, target)} must be a regular file before applying.`);
  }

  return { text: yield* readText(target), mode: info.mode & PERMISSION_BITS };
});

/**
 * Reads a file known to be text, reporting its path on failure.
 */
const readText = Effect.fn('readMergeText')(function* (
  target: string,
): Effect.fn.Return<string, FileSystemError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs
    .readFileString(target)
    .pipe(Effect.mapError((error) => fileSystemError('read', target, error, WRITE_FIX)));
});

/**
 * Publishes planned mutations with atomic file replacement and best-effort rollback on error.
 */
const publish = Effect.fn('publishEjectApply')(function* (
  root: string,
  owner: OwnerFolder,
  mutations: readonly Mutation[],
): Effect.fn.Return<void, CliError | FileSystemError, FileSystem.FileSystem> {
  const written: Mutation[] = [];
  const commit = Effect.gen(function* () {
    for (const mutation of mutations) {
      yield* writeMutation(root, owner, mutation);
      written.push(mutation);
    }
  });
  yield* commit.pipe(
    Effect.onError(() =>
      Effect.forEach(
        written.toReversed(),
        (mutation) =>
          writeMutation(root, owner, {
            ...mutation,
            before: mutation.after,
            after: mutation.before,
          }).pipe(
            Effect.tapError((error) => Effect.logError(error.message)),
            Effect.ignore,
          ),
        { discard: true },
      ),
    ),
  );
});

/**
 * Refuses a stale plan and stages new text beside its target before renaming it.
 */
const writeMutation = Effect.fn('writeEjectMerge')(function* (
  root: string,
  owner: OwnerFolder,
  mutation: Mutation,
): Effect.fn.Return<void, CliError | FileSystemError, FileSystem.FileSystem> {
  const { target, before, after, mode } = mutation;
  const fs = yield* FileSystem.FileSystem;
  yield* checkWriteTargets(root, owner, [target]);
  const current = yield* readRegular(root, target);
  if (current.text !== before) {
    return yield* changedDuringApply(root, target);
  }

  const write =
    after === undefined ? fs.remove(target) : Effect.scoped(replaceText(target, after, mode));
  yield* write.pipe(
    Effect.mapError((error) => fileSystemError('update', target, error, WRITE_FIX)),
  );
});

/**
 * Stages a regular file on the same filesystem and atomically renames it over the destination.
 */
const replaceText = Effect.fn('replaceMergeText')(function* (
  target: string,
  text: string,
  mode: number | undefined,
): Effect.fn.Return<void, PlatformError, FileSystem.FileSystem | Scope.Scope> {
  const fs = yield* FileSystem.FileSystem;
  const directory = path.dirname(target);
  yield* fs.makeDirectory(directory, { recursive: true });
  const temporary = yield* fs.makeTempFileScoped({ directory, prefix: '.eject-apply-' });
  yield* fs.writeFileString(temporary, text);
  if (mode !== undefined) {
    yield* fs.chmod(temporary, mode);
  }

  yield* fs.rename(temporary, target);
});

/**
 * Reports a file edited after the merge used it as an input.
 */
function changedDuringApply(root: string, target: string): CliError {
  return cliError(
    `${displayPath(root, target)} changed during apply. Inspect it and run layouts diff again.`,
  );
}
