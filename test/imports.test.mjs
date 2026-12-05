import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { Imports } from '../app/imports.mjs';
import { readConfig, scan } from '../lib/challenges.mjs';
import { assertUndone, challenge, exec, repo, workspaceFixture } from './helpers.mjs';

test('an expired import can still be canceled', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const imports = new Imports(workspace);
  await imports.init();
  const [category] = (await readConfig(root)).categories;
  const { token } = await imports.create({
    kind: 'folder',
    category,
    name: 'expired-demo',
  });

  const directory = path.join(imports.directory, token);
  const metaFile = path.join(directory, 'meta.json');
  const meta = JSON.parse(await fs.readFile(metaFile, 'utf8'));
  meta.expires = 0;
  await fs.writeFile(metaFile, JSON.stringify(meta));

  await assert.rejects(imports.review(token), /expired/);
  assert.deepEqual(await imports.cancel(token), { ok: true });
  await assert.rejects(fs.access(directory));
  assert.deepEqual(await imports.cancel(token), { ok: true });
  await assert.rejects(imports.cancel('../x'), /Invalid import/);
});

test('extraction counts repeated directory entries toward the entry limit', async (t) => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'ctf-extract-test-'));
  t.after(() => fs.rm(work, { recursive: true, force: true }));
  const extract = path.join(repo, 'app/scripts/extract.py');
  const makeTar = `
import sys, tarfile
with tarfile.open(sys.argv[1], 'w:gz') as archive:
    for _ in range(int(sys.argv[2])):
        info = tarfile.TarInfo('dir')
        info.type = tarfile.DIRTYPE
        info.mode = 0o755
        archive.addfile(info)
`;
  const run = async (count) => {
    const archive = path.join(work, `${count}.tar.gz`);
    const target = path.join(work, `out-${count}`);
    await fs.mkdir(target);
    await exec('python3', ['-c', makeTar, archive, String(count)]);
    return exec('python3', [extract, archive, target]);
  };

  await run(3);
  await assert.rejects(run(10001), (error) => {
    assert.equal(error.code, 65);
    assert.equal(error.stderr.trim(), 'Archive exceeds 10,000 entries.');
    return true;
  });
});

test('folder import publishes reviewed files and can be undone', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const imports = new Imports(workspace);
  await imports.init();
  const {
    categories: [category],
    flagPrefix,
  } = await readConfig(root);
  const name = 'folder-import';
  const target = `${category}/${name}`;
  const files = {
    'README.md': [
      '# Folder import',
      '## Description',
      '## Vulnerability',
      '## Solution',
      '## Environment',
      '## Deploy',
    ].join('\n'),
    flag: `${flagPrefix}{folder_import_fixture}\n`,
    'src/Makefile': 'clean:\npublic:\n',
    'sol/notes.txt': 'Folder import fixture.\n',
    'public/hello.sh': '#!/bin/sh\necho hello\n',
  };
  const { token } = await imports.create({ kind: 'folder', category, name });
  for (const [file, contents] of Object.entries(files)) {
    const stream = Readable.from([Buffer.from(contents)]);
    assert.deepEqual(await imports.upload(token, file, stream), { ok: true });
  }
  const review = await imports.review(token);
  assert.equal(review.target, target);
  assert.deepEqual(review.issues, []);
  await assert.rejects(fs.access(path.join(root, target)), { code: 'ENOENT' });

  const imported = await imports.confirm(token);
  assert.equal(imported.type, 'import');
  assert.equal(imported.status, 'done');
  await assert.rejects(fs.access(path.join(imports.directory, token)), {
    code: 'ENOENT',
  });
  for (const [file, contents] of Object.entries(files)) {
    assert.equal(await fs.readFile(path.join(root, target, file), 'utf8'), contents);
  }
  const script = await fs.stat(path.join(root, target, 'public/hello.sh'));
  assert.equal(script.mode & 0o777, 0o755);

  const undo = await workspace.undo(imported.id);
  await assertUndone(workspace, imported, undo);
  await assert.rejects(fs.access(path.join(root, target)), { code: 'ENOENT' });
  assert.equal(
    await fs.readFile(path.join(root, undo.to, 'README.md'), 'utf8'),
    files['README.md'],
  );
});

test('import review and the challenge list report leaked workspace and imported flags', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const imports = new Imports(workspace);
  await imports.init();
  const { flagPrefix } = await readConfig(root);
  const flagFile = path.join(root, challenge, 'flag');
  const workspaceFlag = (await fs.readFile(flagFile, 'utf8')).trim();
  const importedFlag = `${flagPrefix}{imported_demo_value}`;
  const { token } = await imports.create({
    kind: 'folder',
    category: 'sample',
    name: 'leak-demo',
  });
  for (const [file, contents] of Object.entries({
    'README.md': '# Leak review\n',
    flag: `${importedFlag}\n`,
    'src/Makefile': 'clean:\npublic:\n',
    'sol/notes.txt': 'Example solution.\n',
    'public/own.txt': importedFlag,
    'public/other.txt': workspaceFlag,
  })) {
    await imports.upload(token, file, Readable.from([Buffer.from(contents)]));
  }

  const review = await imports.review(token);
  await imports.confirm(token);
  const { challenges } = await scan(root);
  const listed = challenges.find(({ id }) => id === review.target);
  for (const result of [review, listed]) {
    const leaks = result.issues.filter(({ code }) => code === 'flag-leak');
    assert.deepEqual(leaks, [
      {
        severity: 'error',
        code: 'flag-leak',
        challenge: 'sample/leak-demo',
        message: 'A project flag appears in public/other.txt.',
      },
      {
        severity: 'error',
        code: 'flag-leak',
        challenge: 'sample/leak-demo',
        message: 'A project flag appears in public/own.txt.',
      },
    ]);
    assert.ok(!JSON.stringify(result).includes(workspaceFlag));
    assert.ok(!JSON.stringify(result).includes(importedFlag));
  }
});
