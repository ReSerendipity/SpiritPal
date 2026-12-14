#!/usr/bin/env node
import { cp, mkdir, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const CATEGORY_DIRS = {
  C: ['build'],
  D: ['node_modules'],
  E: ['dist', 'dist-single'],
  F: ['.gradle', '__pycache__', '.mypy_cache', '.pytest_cache', '.kotlin', '.artifacts', 'out'],
};
const PROTECTED = new Set(['.git', 'local', '_archive', '.archive', 'backups', 'models', 'data', '.venv', '.venv-real']);
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

function isWithin(parent, candidate) {
  const rel = relative(parent, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function parseArgs(args) {
  const options = { root: resolve(SCRIPT_DIR, '..'), categories: ['C', 'D', 'E', 'F'], backupRoot: null, dryRun: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (['--root', '--categories', '--backup-root'].includes(arg)) {
      const value = args[++i];
      if (!value) throw new Error(`Missing value for ${arg}`);
      if (arg === '--root') options.root = resolve(value);
      if (arg === '--categories') options.categories = value.split(',').map(item => item.trim().toUpperCase()).filter(Boolean);
      if (arg === '--backup-root') options.backupRoot = resolve(value);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  const invalid = options.categories.filter(category => !Object.hasOwn(CATEGORY_DIRS, category));
  if (invalid.length) throw new Error(`Unsupported categories: ${invalid.join(', ')}`);
  return options;
}

async function collectTargets(root, categories) {
  const names = new Set(categories.flatMap(category => CATEGORY_DIRS[category]).map(name => name.toLowerCase()));
  const found = [];
  async function visit(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || PROTECTED.has(entry.name.toLowerCase())) continue;
      const path = join(dir, entry.name);
      const rel = relative(root, path);
      if (names.has(entry.name.toLowerCase())) found.push({ path, rel });
      else await visit(path);
    }
  }
  await visit(root);
  return found.sort((a, b) => a.rel.split(sep).length - b.rel.split(sep).length || a.rel.localeCompare(b.rel));
}

async function directorySize(path) {
  let bytes = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) bytes += await directorySize(child);
    else if (entry.isFile()) bytes += (await stat(child)).size;
  }
  return bytes;
}

async function moveWithCrossDeviceFallback(source, destination) {
  try {
    await rename(source, destination);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    const temporary = `${destination}.partial-${process.pid}-${Date.now()}`;
    try {
      await cp(source, temporary, { recursive: true, errorOnExist: true, force: false });
      await rename(temporary, destination);
      await rm(source, { recursive: true });
    } catch (copyError) {
      await rm(temporary, { recursive: true, force: true });
      throw copyError;
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const root = await realpath(options.root);
  const rootInfo = await stat(root);
  if (!rootInfo.isDirectory()) throw new Error(`Root is not a directory: ${root}`);
  const targets = await collectTargets(root, options.categories);
  const date = new Date().toISOString().slice(0, 10);
  const identity = createHash('sha256').update(root).digest('hex').slice(0, 8);
  const backupBase = options.backupRoot ?? resolve(process.env.CLEANUP_BACKUP_ROOT || join(homedir(), '.repository-cleanup-backup'));
  const backupRoot = join(backupBase, date, `${basename(root)}-${identity}`);

  console.log(`Root: ${root}`);
  console.log(`Categories: ${options.categories.join(',')}  Mode: ${options.dryRun ? 'DryRun' : 'Move'}`);
  if (!targets.length) {
    console.log('No matching artifact directories.');
    return;
  }

  let totalBytes = 0;
  for (const target of targets) {
    const bytes = await directorySize(target.path);
    totalBytes += bytes;
    console.log(`${options.dryRun ? '[DRY]' : '[MOVE]'} ${(bytes / 1024 / 1024).toFixed(1)} MB  ${target.rel}`);
  }
  if (options.dryRun) {
    console.log(`DryRun total: ${(totalBytes / 1024 / 1024 / 1024).toFixed(2)} GB; no files moved.`);
    return;
  }

  if (isWithin(root, backupRoot)) throw new Error(`Backup root must be outside the project root: ${backupRoot}`);
  await mkdir(backupRoot, { recursive: true });
  const resolvedBackup = await realpath(backupRoot);
  if (isWithin(root, resolvedBackup)) throw new Error(`Backup root must be outside the project root: ${resolvedBackup}`);

  let moved = 0;
  let skipped = 0;
  const failures = [];
  for (const target of targets) {
    if (!(await stat(target.path).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error)))) continue;
    const destination = join(resolvedBackup, target.rel);
    if (await stat(destination).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error))) {
      skipped++;
      console.warn(`[SKIP] Backup already exists; left source untouched: ${target.rel}`);
      continue;
    }
    try {
      await mkdir(dirname(destination), { recursive: true });
      await moveWithCrossDeviceFallback(target.path, destination);
      moved++;
      console.log(`[MOVED] ${target.rel} -> ${destination}`);
    } catch (error) {
      failures.push(target.rel);
      console.error(`[FAIL] ${target.rel}: ${error.message}`);
    }
  }
  console.log(`Done: moved ${moved}, skipped ${skipped}, failed ${failures.length}; ${(totalBytes / 1024 / 1024 / 1024).toFixed(2)} GB planned.`);
  console.log(`Backup: ${resolvedBackup}`);
  if (failures.length) process.exitCode = 1;
}

main().catch(error => {
  console.error(`clean-build-artifacts: ${error.message}`);
  process.exitCode = 1;
});
