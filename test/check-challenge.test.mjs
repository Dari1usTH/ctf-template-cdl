import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const repo = path.resolve(import.meta.dirname, '..');

test('the checker warns about challenge names ending in _private', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ctf-check-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const challenge = path.join(root, 'sample/pie_private');
  await Promise.all(
    ['public', 'sol', 'src'].map((directory) =>
      fs.mkdir(path.join(challenge, directory), { recursive: true }),
    ),
  );
  await Promise.all([
    fs.writeFile(
      path.join(root, 'config'),
      'categories="sample"\ntar_mtime="2016-09-01"\nflag_prefix="CTF"\n',
    ),
    fs.writeFile(
      path.join(challenge, 'README.md'),
      '# Example\n## Description\n## Vulnerability\n## Solution\n## Environment\n## Deploy\n',
    ),
    fs.writeFile(path.join(challenge, 'flag'), 'CTF{example}\n'),
    fs.writeFile(path.join(challenge, 'sol/notes.txt'), 'Solution notes\n'),
    fs.writeFile(path.join(challenge, 'src/Makefile'), 'clean public:\n'),
  ]);

  const args = [path.join(repo, 'lib/check-challenge.mjs'), root, 'sample'];
  const { stdout } = await exec(process.execPath, args);
  assert.match(stdout, /sample\/pie_private: warning: A name ending in _private/);
  assert.match(stdout, /0 error\(s\), 1 warning\(s\)/);

  await fs.rename(challenge, path.join(root, 'sample/private_pie'));
  const { stdout: renamed } = await exec(process.execPath, args);
  assert.match(renamed, /0 error\(s\), 0 warning\(s\)/);
});
