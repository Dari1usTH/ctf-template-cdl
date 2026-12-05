import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { get } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { createApplication } from '../app/server.mjs';
import { readConfig } from '../lib/challenges.mjs';
import { challenge, exec, fixture, publicFile } from './helpers.mjs';

const accessToken = 'test-author-token-0123456789';

async function listen(t, root, options) {
  const { server } = await createApplication({ root, token: accessToken, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('the author API serves and verifies the same archives the CLI creates', async (t) => {
  const root = await fixture(t);
  const privateFile = 'private/notes.txt';
  await fs.mkdir(path.join(root, challenge, 'private'));
  await fs.writeFile(
    path.join(root, challenge, privateFile),
    'Private archive fixture.\n',
  );
  const output = path.join(root, 'cli-output');
  await fs.mkdir(output);
  const cliFiles = new Map();
  for (const kind of ['public', 'private']) {
    const cli = await exec('bash', [path.join(root, `pack-${kind}`), challenge], {
      cwd: output,
    });
    cliFiles.set(kind, cli.stdout.trim().split('\n').at(-1));
  }
  assert.match(
    path.basename(cliFiles.get('private')),
    /^piece_of_pie_private_[a-f0-9]{32}\.tar$/,
  );

  const base = await listen(t, root);

  assert.equal((await fetch(base + '/api/challenges')).status, 401);

  const headers = { 'Content-Type': 'application/json', 'X-CTF-Request': '1' };
  const post = (route, body, extraHeaders) =>
    fetch(base + '/api/' + route, {
      method: 'POST',
      headers: { ...headers, ...extraHeaders },
      body: JSON.stringify(body),
    });
  assert.equal(
    (await post('login', { token: accessToken }, { Origin: 'https://example.test' }))
      .status,
    403,
  );
  const login = await post('login', { token: accessToken });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  headers.Cookie = cookie.split(';')[0];

  const request = {
    selections: [{ id: challenge, public: [publicFile], private: [privateFile] }],
  };
  const preview = await (await post('preview', request)).json();
  assert.equal(preview.blocked, false);
  const packed = await post('pack', { token: preview.token });
  assert.equal(packed.status, 201);
  const manifest = await packed.json();
  assert.equal(manifest.timezone, 'UTC');
  assert.deepEqual(manifest.archives.map((archive) => archive.kind).sort(), [
    'private',
    'public',
  ]);
  for (const archive of manifest.archives) {
    const cliFile = cliFiles.get(archive.kind);
    assert.equal(archive.path, `${archive.kind}/${path.basename(cliFile)}`);
    const relative = encodeURIComponent(`${manifest.folder}/${archive.path}`);
    const downloaded = await fetch(base + '/api/download?path=' + relative, { headers });
    assert.equal(downloaded.status, 200);
    assert.deepEqual(
      Buffer.from(await downloaded.arrayBuffer()),
      await fs.readFile(cliFile),
    );
  }
  const checked = await (await post('check', { folder: manifest.folder })).json();
  assert.equal(checked.ok, true);
});

test('HTTP rejects unauthorized requests and invalid paths', async (t) => {
  const root = await fixture(t);
  const base = await listen(t, root);
  const headers = { 'Content-Type': 'application/json', 'X-CTF-Request': '1' };
  const body = JSON.stringify({ id: challenge });
  const remove = (requestHeaders) =>
    fetch(base + '/api/challenge/delete', {
      method: 'POST',
      headers: requestHeaders,
      body,
    });
  assert.equal((await remove(headers)).status, 401);

  const login = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { ...headers, Origin: base },
    body: JSON.stringify({ token: accessToken }),
  });
  assert.equal(login.status, 200);
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal(
    (await remove({ Cookie, 'Content-Type': 'application/json' })).status,
    403,
  );
  assert.equal(
    (await remove({ ...headers, Cookie, Origin: 'https://example.test' })).status,
    403,
  );

  for (const relative of ['2025-01-01/../missing.tar', '2025-01-01/%2e%2e/missing.tar']) {
    const response = await fetch(base + '/api/download?path=' + relative, {
      headers: { Cookie },
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'Invalid path.' });
  }
  await fs.access(path.join(root, challenge, publicFile));
});

test('HTTP requires an allowed Host and port before routing', async (t) => {
  const root = await fixture(t);
  const lan = '192.0.2.10';
  const publishedPort = 12345;
  const base = await listen(t, root, { allowedHosts: lan, publishedPort });
  assert.equal((await fetch(base + '/api/health')).status, 200);

  const status = (host) =>
    new Promise((resolve, reject) => {
      get(base + '/api/health', { headers: { Host: host } }, (response) => {
        response.resume();
        resolve(response.statusCode);
      }).once('error', reject);
    });
  assert.equal(await status(`localhost:${publishedPort}`), 200);
  assert.equal(await status(`${lan}:${publishedPort}`), 200);
  assert.equal(await status(`example.test:${publishedPort}`), 403);
  assert.equal(await status(`192.0.2.11:${publishedPort}`), 403);
  const wrongPort = new URL(base).port === '65535' ? 65534 : 65535;
  assert.equal(await status(`localhost:${wrongPort}`), 403);
});

test('HTTP import review rejects a TAR containing a symbolic link', async (t) => {
  const root = await fixture(t);
  const base = await listen(t, root);
  const headers = { 'Content-Type': 'application/json', 'X-CTF-Request': '1' };
  const post = (route, body) =>
    fetch(base + '/api/' + route, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  const login = await post('login', { token: accessToken });
  assert.equal(login.status, 200);
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];

  const source = path.join(root, 'archive-fixture');
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'note.txt'), 'Archive fixture.\n');
  await fs.symlink('note.txt', path.join(source, 'note-link'));
  const archive = path.join(root, 'linked.tar');
  await exec('tar', ['-cf', archive, '-C', source, 'note.txt', 'note-link']);

  const [category] = (await readConfig(root)).categories;
  const name = 'linked-archive';
  const started = await post('import/start', { kind: 'archive', category, name });
  assert.equal(started.status, 201);
  const { token } = await started.json();
  const uploaded = await fetch(base + '/api/import/upload?token=' + token, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/octet-stream' },
    body: await fs.readFile(archive),
  });
  assert.equal(uploaded.status, 200);

  const review = await post('import/review', { token });
  assert.equal(review.status, 422);
  assert.deepEqual(await review.json(), {
    error: 'Links and special files are not allowed.',
  });
  const staging = path.join(root, '.ctf-author', 'imports', token, 'content');
  assert.deepEqual(await fs.readdir(staging), []);
  await assert.rejects(fs.access(path.join(root, category, name)), { code: 'ENOENT' });
});
