import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./clean-build-artifacts.mjs', import.meta.url));

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'clean-artifacts-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, 'project');
  const backupRoot = join(temp, 'backup');
  for (const [path, content] of [
    ['app/node_modules/pkg/index.js', 'dependency'],
    ['app/dist/index.html', 'build output'],
    ['LOCAL/node_modules/keep.txt', 'local data'],
    ['data/dist/keep.txt', 'project data'],
    ['.venv/node_modules/keep.txt', 'virtual environment'],
  ]) {
    const target = join(root, path);
    await mkdir(join(target, '..'), { recursive: true });
    await writeFile(target, content);
  }
  return { root, backupRoot };
}

function run(root, backupRoot, ...extra) {
  return spawnSync(process.execPath, [SCRIPT, '--root', root, '--categories', 'C,D,E,F', '--backup-root', backupRoot, ...extra], { encoding: 'utf8' });
}

async function findFile(root, filename) {
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const path = join(root, entry.name);
    if (entry.isFile() && entry.name === filename) return path;
    if (entry.isDirectory()) {
      const found = await findFile(path, filename);
      if (found) return found;
    }
  }
  return null;
}

test('dry run lists cleanable output but preserves protected directories', async t => {
  const { root, backupRoot } = await fixture(t);
  const result = run(root, backupRoot, '--dry-run');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /app[\\/]node_modules/);
  assert.match(result.stdout, /app[\\/]dist/);
  assert.doesNotMatch(result.stdout, /local[\\/]node_modules|data[\\/]dist|\.venv/i);
  await access(join(root, 'app', 'node_modules', 'pkg', 'index.js'));
  await access(join(root, 'LOCAL', 'node_modules', 'keep.txt'));
});

test('moves generated directories to a backup outside the project and leaves protected data', async t => {
  const { root, backupRoot } = await fixture(t);
  const result = run(root, backupRoot);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[MOVED\]/);
  await assert.rejects(access(join(root, 'app', 'node_modules')));
  await assert.rejects(access(join(root, 'app', 'dist')));
  await access(join(root, 'LOCAL', 'node_modules', 'keep.txt'));
  await access(join(root, 'data', 'dist', 'keep.txt'));
  await access(join(root, '.venv', 'node_modules', 'keep.txt'));
  assert.ok(await findFile(backupRoot, 'index.js'), 'dependency should be recoverable from the backup');
  assert.ok(await findFile(backupRoot, 'index.html'), 'build output should be recoverable from the backup');
});

test('rejects a backup location inside the project root', async t => {
  const { root } = await fixture(t);
  const result = run(root, join(root, 'backup'));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /outside the project root/);
  await access(join(root, 'app', 'dist', 'index.html'));
});
