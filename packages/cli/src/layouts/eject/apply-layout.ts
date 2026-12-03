import type { PlatformError } from 'effect/PlatformError';

import { Effect, FileSystem } from 'effect';
import path from 'node:path';

import type { EjectedLayout } from '#layouts/eject/eject-transform.ts';

import { cliError, fileSystemError, type CliError, type FileSystemError } from '#cli-error.ts';
import { withLayoutApplyLock } from '#layouts/eject/apply-lock.ts';
import { checkWriteTargets, displayPath, type OwnerFolder } from '#layouts/eject/eject-owner.ts';
import { SHARED_DIR } from '#layouts/eject/eject-transform.ts';
import { mergeFile } from '#layouts/eject/merge-file.ts';
import {
  isProvenancePath,
  PROVENANCE_DIR,
  PROVENANCE_FILE,
  provenanceFiles,
  provenancePaths,
  readProvenance,
  type StoredProvenance,
} from '#layouts/eject/provenance.ts';

/**
 * Source files the eject transform can write into a layout or its shared directory.
 */
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.css']);

/**
 * The ordinary permissions preserved when a replacement is installed.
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
   * The effect of the merge on this file. Retained helpers are still referenced by layout source.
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
 * Applies an ejected layout using a baseline read under the owner lock. Read-only previews can
 * reuse the caller's verified baseline.
 */
export const applyLayout = Effect.fn('applyLayout')(function* (
  options: ApplyOptions,
): Effect.fn.Return<LayoutApply, CliError | FileSystemError, FileSystem.FileSystem> {
  if (options.dryRun) {
    return yield* applyLayoutLocked(options);
  }

  const { root, owner, dir } = options;
  const transaction = Effect.gen(function* () {
    yield* checkWriteTargets(root, owner, [path.join(dir, PROVENANCE_DIR)], 'read');
    const stored = yield* readProvenance(dir, displayPath(root, dir));
    return yield* applyLayoutLocked({ ...options, stored });
  });
  return yield* withLayoutApplyLock(root, owner, transaction);
});

/**
 * Merges against a verified baseline, writing provenance last. The caller must hold the owner lock
 * for a write, including the read that produced the baseline. A failed write rolls back files
 * published earlier in the transaction.
 */
export const applyLayoutLocked = Effect.fn('applyLayoutLocked')(function* (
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

  const ownPaths = paths.filter((file) => !isSharedPath(file));
  const ownFiles = new Map(
    yield* Effect.forEach(ownPaths, (file) =>
      Effect.map(planFile(options, file, base[file], kit[file]), (plan) => [file, plan] as const),
    ),
  );
  const projected = new Map(
    [...ownFiles.values()].flatMap(itemMutation).map(({ target, after }) => [target, after]),
  );
  const files = yield* Effect.forEach(paths, (file) => {
    const own = ownFiles.get(file);
    return own === undefined
      ? planSharedFile(options, file, base, kit, projected)
      : Effect.succeed(own);
  });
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
 * Whether the provenance path is shared across the owner's layouts.
 */
function isSharedPath(file: string): boolean {
  return file.startsWith(`${SHARED_DIR}/`);
}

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
  const target = path.join(isSharedPath(file) ? owner.layoutsDir : dir, file);
  yield* checkWriteTargets(root, owner, [target]);
  const current = yield* readRegular(root, target);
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
 * Keeps a helper with live references, including references in the layout after its merge.
 */
const planSharedFile = Effect.fn('planSharedFile')(function* (
  options: ApplyOptions,
  file: string,
  base: Readonly<Record<string, string>>,
  kit: Readonly<Record<string, string>>,
  projected: ReadonlyMap<string, string | undefined>,
): Effect.fn.Return<PlannedFile, CliError | FileSystemError, FileSystem.FileSystem> {
  const plan = yield* planFile(options, file, base[file], kit[file]);
  if (kit[file] !== undefined || plan.mutation?.before === undefined) {
    return plan;
  }

  const used = yield* sharedFileInUse(options.owner.layoutsDir, options.dir, file, projected);
  return used ? { report: { path: file, status: 'retained' } } : plan;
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
 * Checks the merged layout, its local files, and sibling layouts and baselines before deleting a
 * helper. Treats a matching name in source as use, including extensionless imports.
 */
const sharedFileInUse = Effect.fn('sharedFileInUse')(function* (
  layouts: string,
  own: string,
  file: string,
  projected: ReadonlyMap<string, string | undefined>,
): Effect.fn.Return<boolean, FileSystemError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const helper = path.join(layouts, file);
  const basename = path.basename(helper);
  const stem = path.basename(basename, path.extname(basename));
  /**
   * Checks for the helper's file name or an extensionless import.
   */
  const refers = (text: string) =>
    text.includes(basename) || text.includes(`/${stem}'`) || text.includes(`/${stem}"`);
  if ([...projected.values()].some((text) => text !== undefined && refers(text))) {
    return true;
  }

  const names = yield* fs
    .readDirectory(layouts)
    .pipe(Effect.mapError((error) => fileSystemError('list', layouts, error, WRITE_FIX)));
  for (const name of names) {
    const dir = path.join(layouts, name);
    if (
      !name.startsWith('.') &&
      (yield* refersToHelper(dir, helper, refers, dir === own ? projected : undefined))
    ) {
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
  helper: string,
  refers: (text: string) => boolean,
  projected: ReadonlyMap<string, string | undefined> | undefined,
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
          .filter((entry) =>
            projected === undefined
              ? entry === PROVENANCE_DIR || !entry.startsWith('.')
              : entry !== PROVENANCE_DIR,
          )
          .map((entry) => path.join(target, entry)),
      );
      continue;
    }

    const name = path.basename(target);
    const candidate =
      projected !== undefined ||
      name === PROVENANCE_FILE ||
      SOURCE_EXTENSIONS.has(path.extname(name));
    if (info?.type !== 'File' || !candidate || target === helper || projected?.has(target)) {
      continue;
    }

    const text = yield* readText(target);
    if (refers(text)) {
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
 * Publishes planned mutations and rolls back earlier writes if a later one fails.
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
    Effect.uninterruptible,
  );
});

/**
 * Refuses a stale plan and stages new text beside its target before renaming it.
 */
const writeMutation = Effect.fn('writeEjectMerge')(
  function* (
    root: string,
    owner: OwnerFolder,
    mutation: Mutation,
  ): Effect.fn.Return<void, CliError | FileSystemError | PlatformError, FileSystem.FileSystem> {
    const { target, before, after, mode } = mutation;
    const fs = yield* FileSystem.FileSystem;
    yield* checkWriteTargets(root, owner, [target]);
    const directory = path.dirname(target);
    yield* fs.makeDirectory(directory, { recursive: true });
    const stage = yield* fs.makeTempDirectory({ directory, prefix: '.eject-apply-' });
    const incoming = path.join(stage, 'incoming');
    const displaced = path.join(stage, 'displaced');
    let keepStage = false;
    const commit = Effect.gen(function* () {
      if (after !== undefined) {
        yield* fs.writeFileString(incoming, after);
        if (mode !== undefined) {
          yield* fs.chmod(incoming, mode);
        }
      }

      yield* checkWriteTargets(root, owner, [target]);
      const current = yield* readRegular(root, target);
      if (current.text !== before) {
        return yield* changedDuringApply(root, target);
      }

      const install = after === undefined ? Effect.void : linkForApply(root, incoming, target);
      if (before === undefined) {
        return yield* install;
      }

      // Moving the old entry aside lets us check the bytes we actually displaced, even if an
      // editor saved by renaming its own temporary file after our last read.
      yield* fs.rename(target, displaced).pipe(
        Effect.catchIf(
          (error) => error.reason._tag === 'NotFound',
          () => Effect.fail(changedDuringApply(root, target)),
        ),
      );
      const checkedInstall = Effect.gen(function* () {
        const moved = yield* readRegular(root, displaced);
        if (moved.text !== before || moved.mode !== current.mode) {
          return yield* changedDuringApply(root, target);
        }

        yield* install;
      });
      yield* checkedInstall.pipe(
        Effect.onError(() =>
          fs.link(displaced, target).pipe(
            Effect.catchIf(
              (error) => error.reason._tag === 'AlreadyExists',
              () => Effect.void,
            ),
            Effect.tapError((error) => {
              keepStage = true;
              return Effect.logError(
                `Could not restore ${target}. Its previous contents are in ${displaced}. ` +
                  error.message,
              );
            }),
            Effect.ignore,
          ),
        ),
      );
    });
    yield* commit.pipe(
      Effect.ensuring(
        Effect.suspend(() =>
          keepStage
            ? Effect.void
            : fs.remove(stage, { recursive: true, force: true }).pipe(
                Effect.tapError((error) => Effect.logError(error.message)),
                Effect.ignore,
              ),
        ),
      ),
    );
  },
  (effect, _root, _owner, { target }) =>
    Effect.mapError(effect, (error) =>
      error._tag === 'PlatformError' ? fileSystemError('update', target, error, WRITE_FIX) : error,
    ),
);

/**
 * Installs staged bytes only into a vacant path, preserving an editor's save if one arrived first.
 */
const linkForApply = Effect.fn('linkForApply')(function* (
  root: string,
  incoming: string,
  target: string,
): Effect.fn.Return<void, CliError | PlatformError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.link(incoming, target).pipe(
    Effect.catchIf(
      (error) => error.reason._tag === 'AlreadyExists',
      () => Effect.fail(changedDuringApply(root, target)),
    ),
  );
});

/**
 * Reports a file edited after the merge used it as an input.
 */
function changedDuringApply(root: string, target: string): CliError {
  return cliError(
    `${displayPath(root, target)} changed during apply. Inspect it and run layouts diff again.`,
  );
}
