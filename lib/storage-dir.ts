import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PROJECT_DATA_DIR = path.resolve(process.cwd(), '.data');
const TMP_DATA_DIR = path.resolve(os.tmpdir(), 'teleflix-data');

interface CachedMemoryEntry {
  raw: string;
  mtimeMs: number;
}

const globalStorage = globalThis as typeof globalThis & {
  __teleflixWritableDir?: string;
  __teleflixMemoryFiles?: Map<string, CachedMemoryEntry>;
};

function getMemoryStore(): Map<string, CachedMemoryEntry> {
  if (!globalStorage.__teleflixMemoryFiles) {
    globalStorage.__teleflixMemoryFiles = new Map<string, CachedMemoryEntry>();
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

function getWritableDataDirSync(): string {
  if (globalStorage.__teleflixWritableDir) {
    return globalStorage.__teleflixWritableDir;
  }

  for (const candidate of [PROJECT_DATA_DIR, TMP_DATA_DIR]) {
    try {
      fsSync.mkdirSync(candidate, { recursive: true });
      const probe = resolveConfinedPath(candidate, '.write-probe');
      fsSync.writeFileSync(probe, 'ok', 'utf8');
      try {
        fsSync.unlinkSync(probe);
      } catch {
        // ignore
      }
      globalStorage.__teleflixWritableDir = candidate;
      return candidate;
    } catch {
      // Continue trying fallback candidate
    }
  }

  globalStorage.__teleflixWritableDir = TMP_DATA_DIR;
  return TMP_DATA_DIR;
}

export async function readStorageJson<T>(fileName: string): Promise<T | null> {
  const mem = getMemoryStore().get(fileName);
  const candidates = Array.from(
    new Set([
      globalStorage.__teleflixWritableDir || PROJECT_DATA_DIR,
      TMP_DATA_DIR,
      PROJECT_DATA_DIR,
    ])
  );

  let newestTarget: string | null = null;
  let newestMtime = -1;

  for (const dir of candidates) {
    try {
      const target = resolveConfinedPath(dir, fileName);
      const stat = await fs.stat(target);
      if (stat.mtimeMs > newestMtime) {
        newestMtime = stat.mtimeMs;
        newestTarget = target;
      }
    } catch {
      // try next location
    }
  }

  if (newestTarget) {
    try {
      if (mem && mem.mtimeMs === newestMtime && mem.mtimeMs > 0) {
        return JSON.parse(mem.raw) as T;
      }
      const raw = await fs.readFile(newestTarget, 'utf8');
      getMemoryStore().set(fileName, { raw, mtimeMs: newestMtime });
      return JSON.parse(raw) as T;
    } catch {
      // fallback to memory store
    }
  }

  if (mem) {
    try {
      return JSON.parse(mem.raw) as T;
    } catch {
      return null;
    }
  }

  return null;
}

export function readStorageJsonSync<T>(fileName: string): T | null {
  const mem = getMemoryStore().get(fileName);
  const candidates = Array.from(
    new Set([
      globalStorage.__teleflixWritableDir || PROJECT_DATA_DIR,
      TMP_DATA_DIR,
      PROJECT_DATA_DIR,
    ])
  );

  let newestTarget: string | null = null;
  let newestMtime = -1;

  for (const dir of candidates) {
    try {
      const target = resolveConfinedPath(dir, fileName);
      const stat = fsSync.statSync(target);
      if (stat.mtimeMs > newestMtime) {
        newestMtime = stat.mtimeMs;
        newestTarget = target;
      }
    } catch {
      // try next location
    }
  }

  if (newestTarget) {
    try {
      if (mem && mem.mtimeMs === newestMtime && mem.mtimeMs > 0) {
        return JSON.parse(mem.raw) as T;
      }
      const raw = fsSync.readFileSync(newestTarget, 'utf8');
      getMemoryStore().set(fileName, { raw, mtimeMs: newestMtime });
      return JSON.parse(raw) as T;
    } catch {
      // fallback to memory store
    }
  }

  if (mem) {
    try {
      return JSON.parse(mem.raw) as T;
    } catch {
      return null;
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
      const stat = await fs.stat(target).catch(() => null);
      globalStorage.__teleflixWritableDir = dir;
      getMemoryStore().set(fileName, { raw: serialized, mtimeMs: stat?.mtimeMs || Date.now() });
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
    getMemoryStore().set(fileName, { raw: serialized, mtimeMs: 0 });
    return;
  }

  if (lastError) {
    getMemoryStore().set(fileName, { raw: serialized, mtimeMs: 0 });
  }
}

export function writeStorageJsonSync(fileName: string, data: unknown): void {
  const serialized = JSON.stringify(data, null, 2);
  const dirs = Array.from(new Set([getWritableDataDirSync(), TMP_DATA_DIR]));

  for (const dir of dirs) {
    try {
      fsSync.mkdirSync(dir, { recursive: true });
      const target = resolveConfinedPath(dir, fileName);
      fsSync.writeFileSync(target, serialized, 'utf8');
      const stat = fsSync.statSync(target);
      globalStorage.__teleflixWritableDir = dir;
      getMemoryStore().set(fileName, { raw: serialized, mtimeMs: stat.mtimeMs || Date.now() });
      return;
    } catch (err) {
      if (!isReadOnlyFsError(err)) {
        break;
      }
    }
  }

  getMemoryStore().set(fileName, { raw: serialized, mtimeMs: 0 });
}
