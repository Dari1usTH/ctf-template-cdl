import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Workspace } from '../app/workspace.mjs';
import { scan } from '../lib/challenges.mjs';
import {
  assertUndone,
  challenge,
  exec,
  publicFile,
  workspaceFixture,
} from './helpers.mjs';

function packageRequest(...files) {
  return { selections: [{ id: challenge, public: files, private: [] }] };
}

test('the CLI, challenge list and preview detect leaks without printing flags', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const directory = path.join(root, challenge);
  const flag = await fs.readFile(path.join(directory, 'flag'), 'utf8');
  await fs.mkdir(path.join(directory, 'private'));
  await fs.writeFile(path.join(directory, 'private/notes.txt'), 'private example');
  await fs.copyFile(
    path.join(directory, 'private/notes.txt'),
    path.join(directory, 'public/copy.txt'),
  );
  await fs.writeFile(path.join(directory, 'public/value.txt'), flag);
  await fs.mkdir(path.join(directory, 'public/sol'));
  await fs.writeFile(path.join(directory, 'public/sol/notes.txt'), 'answer notes');

  await assert.rejects(
    exec('bash', [path.join(root, 'check-challenge'), 'sample'], { cwd: os.tmpdir() }),
    (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stdout, /project flag/);
      assert.match(error.stdout, /Private content/);
      assert.match(error.stdout, /Sensitive file/);
      assert.ok(!error.stdout.includes(flag.trim()));
      return true;
    },
  );

  const listing = await scan(root);
  const issueCodes = new Set(['flag-leak', 'private-leak', 'sensitive-path']);
  const listed = listing.challenges.find(({ id }) => id === challenge);
  assert.deepEqual(new Set(listed.issues.map(({ code }) => code)), issueCodes);
  assert.ok(!JSON.stringify(listing).includes(flag.trim()));

  const preview = await workspace.preview(
    packageRequest('public/value.txt', 'public/copy.txt', 'public/sol/notes.txt'),
  );
  assert.equal(preview.blocked, true);
  assert.deepEqual(new Set(preview.issues.map(({ code }) => code)), issueCodes);
  assert.ok(!JSON.stringify(preview).includes(flag.trim()));
});

test('undoing a creation does not trash a newer batch in the same folder', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const create = async () => {
    const preview = await workspace.preview(packageRequest(publicFile));
    return workspace.pack(preview.token);
  };

  const first = await create();
  await workspace.remove(first.folder);
  const second = await create();
  assert.equal(second.folder, first.folder);

  await assert.rejects(workspace.undo(first.id), /replaced/);
  await fs.access(path.join(root, 'Challenges', second.folder, 'manifest.json'));
});

test('default web packaging keeps empty public directories like the CLI', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  await fs.mkdir(path.join(root, challenge, 'public/uploads'));
  const output = path.join(root, 'cli-output');
  await fs.mkdir(output);
  const cli = await exec('bash', [path.join(root, 'pack-public'), challenge], {
    cwd: output,
  });
  const cliFile = cli.stdout.trim().split('\n').at(-1);

  const { challenges } = await scan(root);
  const { defaults } = challenges.find((c) => c.id === challenge);
  const preview = await workspace.preview({
    selections: [{ id: challenge, public: defaults.public, private: [] }],
  });
  const manifest = await workspace.pack(preview.token);
  const apiFile = path.join(
    root,
    'Challenges',
    manifest.folder,
    manifest.archives[0].path,
  );

  const list = async (file) =>
    (await exec('tar', ['-tf', file])).stdout.trim().split('\n');
  assert.ok((await list(cliFile)).includes('piece_of_pie/uploads/'));
  assert.deepEqual(await list(apiFile), await list(cliFile));
  assert.deepEqual(await fs.readFile(apiFile), await fs.readFile(cliFile));
});

test('hard-linked files produce the same archive in the CLI and the API', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const source = path.join(root, challenge, publicFile);
  await fs.link(source, path.join(path.dirname(source), 'piece_of_pie_copy'));
  const output = path.join(root, 'cli-output');
  await fs.mkdir(output);
  const cli = await exec('bash', [path.join(root, 'pack-public'), challenge], {
    cwd: output,
  });
  const cliFile = cli.stdout.trim().split('\n').at(-1);

  const { challenges } = await scan(root);
  const { defaults } = challenges.find((c) => c.id === challenge);
  const preview = await workspace.preview({
    selections: [{ id: challenge, public: defaults.public, private: [] }],
  });
  const manifest = await workspace.pack(preview.token);
  const apiFile = path.join(
    root,
    'Challenges',
    manifest.folder,
    manifest.archives[0].path,
  );

  const [cliBytes, apiBytes] = await Promise.all([
    fs.readFile(cliFile),
    fs.readFile(apiFile),
  ]);
  assert.ok(cliBytes.equals(apiBytes), 'CLI and API archives differ');
  assert.ok(!(await exec('tar', ['-tvf', cliFile])).stdout.includes(' link to '));
});

test('undo restores a deleted archive only while its batch exists', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const preview = await workspace.preview(packageRequest(publicFile));
  const { folder, archives } = await workspace.pack(preview.token);
  const relative = `${folder}/${archives[0].path}`;
  const archive = path.join(workspace.output, relative);
  const original = await fs.readFile(archive);

  const removed = await workspace.remove(relative);
  assert.equal(removed.type, 'delete');
  await assert.rejects(fs.access(archive), { code: 'ENOENT' });
  assert.deepEqual(await fs.readFile(path.join(root, removed.to)), original);
  await assertUndone(workspace, removed, await workspace.undo(removed.id));
  assert.deepEqual(await fs.readFile(archive), original);

  const archiveDeletion = await workspace.remove(relative);
  const batchDeletion = await workspace.remove(folder);
  await assert.rejects(workspace.undo(archiveDeletion.id), {
    status: 409,
    message: /Parent directory is missing/,
  });
  await assert.rejects(fs.access(path.join(workspace.output, folder)), {
    code: 'ENOENT',
  });
  await workspace.undo(batchDeletion.id);
  await workspace.undo(archiveDeletion.id);
  assert.deepEqual(await fs.readFile(archive), original);
});

test('undo restores a deleted challenge to its category', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const source = path.join(root, challenge);
  const original = await fs.readFile(path.join(source, publicFile));

  const removed = await workspace.removeChallenge(challenge);
  assert.equal(removed.type, 'challenge-delete');
  await assert.rejects(fs.access(source), { code: 'ENOENT' });
  assert.deepEqual(await fs.readFile(path.join(root, removed.to, publicFile)), original);
  await assertUndone(workspace, removed, await workspace.undo(removed.id));
  assert.deepEqual(await fs.readFile(path.join(source, publicFile)), original);
});

test('startup recovers a pending undo whose move completed', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const removed = await workspace.removeChallenge(challenge);
  const undo = await workspace.undo(removed.id);

  // Model a stop after the move and before the journal records were updated.
  await workspace.saveOperation(removed);
  await workspace.saveOperation({ ...undo, status: 'pending' });

  const restarted = new Workspace(root);
  await restarted.init();
  const recovered = (await restarted.operations()).find((entry) => entry.id === undo.id);
  await assertUndone(restarted, removed, recovered);
  assert.ok(
    (await restarted.logs()).some(
      (event) => event.type === 'recovered' && event.operation === undo.id,
    ),
  );
  await fs.access(path.join(root, challenge, publicFile));
  await assert.rejects(fs.access(path.join(root, removed.to)), { code: 'ENOENT' });
});

test('batches list checked and missing archives and inspect verifies their history', async (t) => {
  const { root, workspace } = await workspaceFixture(t);
  const source = path.join(root, challenge, 'public');
  const pack = async (...files) => {
    const request = packageRequest(...files.map((file) => `public/${file}`));
    const preview = await workspace.preview(request);
    return workspace.pack(preview.token);
  };

  await fs.writeFile(path.join(source, 'notes.txt'), 'Original notes.\n');
  await fs.writeFile(path.join(source, 'old.txt'), 'Old notes.\n');
  const first = await pack('notes.txt', 'old.txt');
  const firstArchive = first.archives[0];
  const firstPath = `${first.folder}/${firstArchive.path}`;
  assert.deepEqual(await workspace.inspect(firstPath), {
    archive: firstArchive,
    verified: true,
    previous: null,
    diff: null,
  });
  // Place the first batch in the past so ordering is independent of clock precision.
  await fs.writeFile(
    path.join(workspace.output, first.folder, 'manifest.json'),
    JSON.stringify({ ...first, createdAt: '2000-01-01T00:00:00.000Z' }),
  );
  const report = await workspace.checkBatch(first.folder);
  assert.equal(report.ok, true);

  await fs.writeFile(path.join(source, 'notes.txt'), 'Updated notes.\n');
  await fs.writeFile(path.join(source, 'new.txt'), 'New notes.\n');
  const second = await pack('notes.txt', 'new.txt');
  const secondArchive = second.archives[0];
  const secondPath = `${second.folder}/${secondArchive.path}`;
  const batches = await workspace.batches();
  assert.deepEqual(
    batches.map(({ id }) => id),
    [second.id, first.id],
  );
  assert.equal(batches[0].check, null);
  assert.deepEqual(batches[1].check, report);
  assert.deepEqual(batches[1].archives, [
    { ...firstArchive, files: undefined, missing: false },
  ]);
  assert.deepEqual(await workspace.inspect(secondPath), {
    archive: secondArchive,
    verified: true,
    previous: firstPath,
    diff: {
      added: ['piece_of_pie/new.txt'],
      removed: ['piece_of_pie/old.txt'],
      modified: ['piece_of_pie/notes.txt'],
    },
  });

  await fs.appendFile(path.join(workspace.output, firstPath), 'Changed archive.');
  await assert.rejects(workspace.inspect(secondPath), {
    status: 409,
    message: /Previous archive was modified/,
  });
  await workspace.remove(firstPath);
  assert.equal((await workspace.batches())[1].archives[0].missing, true);
  assert.equal((await workspace.inspect(secondPath)).previous, null);

  await fs.appendFile(path.join(workspace.output, secondPath), 'Changed archive.');
  await assert.rejects(workspace.inspect(secondPath), {
    status: 409,
    message: /checksum does not match the manifest/,
  });
});
