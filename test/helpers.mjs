import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Workspace } from '../app/workspace.mjs';

export const exec = promisify(execFile);
export const repo = path.resolve(import.meta.dirname, '..');
export const challenge = 'sample/piece_of_pie';
export const publicFile = 'public/piece_of_pie';

export async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ctf-author-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const file of [
    'config',
    'check-challenge',
    'pack-public',
    'pack-private',
    'lib',
    'util',
    'sample',
  ]) {
    await fs.cp(path.join(repo, file), path.join(root, file), { recursive: true });
  }
  return root;
}

export async function workspaceFixture(t) {
  const root = await fixture(t);
  const workspace = new Workspace(root);
  await workspace.init();
  return { root, workspace };
}

export async function assertUndone(workspace, operation, undo) {
  assert.equal(undo.status, 'done');
  assert.equal(undo.undoOf, operation.id);
  const operations = await workspace.operations();
  assert.deepEqual(
    operations.find((entry) => entry.id === operation.id),
    { ...operation, status: 'undone', undoneBy: undo.id },
  );
}
