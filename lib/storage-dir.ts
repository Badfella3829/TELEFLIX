import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PROJECT_DATA_DIR = path.resolve(process.cwd(), '.data');
const TMP_DATA_DIR = path.resolve(os.tmpdir(), 'teleflix-data');

const globalStorage = globalThis as typeof globalThis & {
  __teleflixWritableDir?: string;
  __teleflixMemoryFiles?: Map<string, string>;
};

function getMemoryStore(): Map<string, string> {
  if (!globalStorage.__teleflixMemoryFiles) {
    globalStorage.__teleflixMemoryFiles = new Map<string, string>();
  }
  return globalStorage.__teleflixMemoryFiles;
}

function resolveConfinedPath(baseDir: string, fileName: string): string {
  const safeName = path.basename(fileName);
  if (!safeName || safeName !== fileName || safeName.includes('..')) {
    throw new Error('Invalid storage filename');
  }
  const target = path.resolve(baseDir, safeName);
  if (!target.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid confined storage path');
  }
  return target;
}

function isReadOnlyFsError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === 'EROFS' || code === 'EACCES' || code === 'EPERM';
}

export async function getWritableDataDir(): Promise<string> {
  if (globalStorage.__teleflixWritableDir) {
    return globalStorage.__teleflixWritableDir;
  }

  for (const candidate of [PROJECT_DATA_DIR, TMP_DATA_DIR]) {
    try {
      await fs.mkdir(candidate, { recursive: true });
      const probe = resolveConfinedPath(candidate, '.write-probe');
      await fs.writeFile(probe, 'ok', 'utf8');
      await fs.unlink(probe).catch(() => {});
      globalStorage.__teleflixWritableDir = candidate;
      return candidate;
    } catch (err) {
      if (!isReadOnlyFsError(err)) {
        // Continue trying fallback candidate
      }
    }
  }

  globalStorage.__teleflixWritableDir = TMP_DATA_DIR;
  return TMP_DATA_DIR;
}

export async function readStorageJson<T>(fileName: string): Promise<T | null> {
  const mem = getMemoryStore().get(fileName);
  if (mem) {
    try {
      return JSON.parse(mem) as T;
    } catch {
      // fall through to disk
    }
  }

  const candidates = Array.from(
    new Set([
      globalStorage.__teleflixWritableDir || PROJECT_DATA_DIR,
      TMP_DATA_DIR,
      PROJECT_DATA_DIR,
    ])
  );

  for (const dir of candidates) {
    try {
      const target = resolveConfinedPath(dir, fileName);
      const raw = await fs.readFile(target, 'utf8');
      getMemoryStore().set(fileName, raw);
      return JSON.parse(raw) as T;
    } catch {
      // try next location
    }
  }

  return null;
}

export async function writeStorageJson(
  fileName: string,
  data: unknown,
  options?: { exclusive?: boolean }
): Promise<void> {
  const serialized = JSON.stringify(data, null, 2);

  if (options?.exclusive && getMemoryStore().has(fileName)) {
    const err = new Error('ALREADY_EXISTS') as Error & { code?: string };
    err.code = 'EEXIST';
    throw err;
  }

  const dirs = Array.from(new Set([await getWritableDataDir(), TMP_DATA_DIR]));
  let lastError: unknown;

  for (const dir of dirs) {
    try {
      await fs.mkdir(dir, { recursive: true });
      const target = resolveConfinedPath(dir, fileName);
      await fs.writeFile(target, serialized, {
        encoding: 'utf8',
        ...(options?.exclusive ? { flag: 'wx' } : {}),
      });
      globalStorage.__teleflixWritableDir = dir;
      getMemoryStore().set(fileName, serialized);
      return;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'EEXIST') {
        throw err;
      }
      lastError = err;
      if (!isReadOnlyFsError(err)) {
        break;
      }
    }
  }

  // Always preserve in-memory state if container filesystem is completely read-only
  if (isReadOnlyFsError(lastError)) {
    getMemoryStore().set(fileName, serialized);
    return;
  }

  if (lastError) {
    getMemoryStore().set(fileName, serialized);
  }
}
