import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const repo = path.resolve(import.meta.dirname, '..');

test('public and private CLI archives have distinct names for identical bytes', async (t) => {
  const output = await fs.mkdtemp(path.join(os.tmpdir(), 'ctf-pack-test-'));
  t.after(() => fs.rm(output, { recursive: true, force: true }));
  const challenge = path.join(output, 'fixture');
  for (const kind of ['public', 'private']) {
    const directory = path.join(challenge, kind);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, 'content.txt'), 'same contents\n');
  }

  await exec(path.join(repo, 'pack-public'), [challenge], { cwd: output });
  const publicArchive = (await fs.readdir(output)).find((name) => name.endsWith('.tar'));
  assert.match(publicArchive, /^fixture_[a-f0-9]{32}\.tar$/);

  await exec(path.join(repo, 'pack-private'), [challenge], { cwd: output });
  const privateArchive = publicArchive.replace('fixture_', 'fixture_private_');
  assert.deepEqual(
    await fs.readFile(path.join(output, privateArchive)),
    await fs.readFile(path.join(output, publicArchive)),
  );
});
