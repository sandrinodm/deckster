import { Effect, FileSystem, Semaphore } from 'effect';
import path from 'node:path';

import type { OwnerFolder } from '#layouts/eject/eject-owner.ts';

import { cliError, fileSystemError, type CliError, type FileSystemError } from '#cli-error.ts';
import { checkWriteTargets, displayPath } from '#layouts/eject/eject-owner.ts';

/**
 * How long a process waits for another process to finish applying.
 */
const LOCK_WAIT_MS = 30_000;

/**
 * How often to retry creating an occupied lock file.
 */
const LOCK_POLL_MS = 50;

/**
 * Local permits also serialize callers using an injected filesystem.
 */
const OWNERS = new Map<string, { semaphore: Semaphore.Semaphore; users: number }>();

/**
 * Serializes a provenance read and write transaction per owner. The scoped lock file also prevents
 * a second process from reading a transaction halfway through publication.
 */
export const withLayoutApplyLock = Effect.fn('withLayoutApplyLock')(function* <A, E, R>(
  root: string,
  owner: OwnerFolder,
  transaction: Effect.Effect<A, E, R>,
): Effect.fn.Return<A, E | CliError | FileSystemError, R | FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const layouts = yield* fs
    .realPath(owner.layoutsDir)
    .pipe(Effect.orElseSucceed(() => path.resolve(owner.layoutsDir)));
  const lock = path.join(owner.layoutsDir, '.apply.lock');
  const register = Effect.sync(() => {
    const queue = OWNERS.get(layouts) ?? { semaphore: Semaphore.makeUnsafe(1), users: 0 };
    queue.users += 1;
    OWNERS.set(layouts, queue);
    return queue;
  });
  const locked = Effect.scoped(
    Effect.gen(function* () {
      yield* checkWriteTargets(root, owner, [lock]);
      yield* Effect.acquireRelease(takeLock(root, lock), () =>
        fs.remove(lock, { force: true }).pipe(
          Effect.tapError((error) => Effect.logError(error.message)),
          Effect.ignore,
        ),
      );
      return yield* transaction;
    }),
  );
  return yield* Effect.acquireUseRelease(
    register,
    (queue) => queue.semaphore.withPermit(locked),
    (queue) =>
      Effect.sync(() => {
        queue.users -= 1;
        if (queue.users === 0) {
          OWNERS.delete(layouts);
        }
      }),
  );
});

/**
 * Claims an exclusive file without truncating another process's lock.
 */
const takeLock = Effect.fn('takeLayoutApplyLock')(function* (
  root: string,
  lock: string,
): Effect.fn.Return<void, CliError | FileSystemError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  for (let elapsed = 0; elapsed < LOCK_WAIT_MS; elapsed += LOCK_POLL_MS) {
    const acquired = yield* fs.writeFileString(lock, '', { flag: 'wx' }).pipe(
      Effect.as(true),
      Effect.catchIf(
        (error) => error.reason._tag === 'AlreadyExists',
        () => Effect.succeed(false),
      ),
      Effect.mapError((error) =>
        fileSystemError('lock', lock, error, 'Check that the layout folder is writable.'),
      ),
    );
    if (acquired) {
      return;
    }

    yield* Effect.sleep(LOCK_POLL_MS);
  }

  return yield* cliError(
    `Timed out waiting for ${displayPath(root, lock)}. ` +
      'If no apply is running, remove the lock file and retry.',
  );
});
