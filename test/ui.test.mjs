import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApplication } from '../app/server.mjs';

test('the author server serves each UI asset', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ctf-author-ui-test-'));
  const { server } = await createApplication({
    root,
    token: 'test-author-token-0123456789',
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const asset of [
    '',
    'app.js',
    'ui.js',
    'archives.js',
    'challenges.js',
    'import-dialog.js',
    'style.css',
  ]) {
    const response = await fetch(`${base}/${asset}`);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  }
});

test('canceling a trash confirmation does not reuse the previous answer', async (t) => {
  let onClose;
  const dialog = {
    returnValue: '',
    addEventListener: (type, listener) => (onClose = listener),
    showModal() {},
    close(value) {
      if (value !== undefined) this.returnValue = value;
      onClose();
    },
  };
  globalThis.document = {
    querySelector: (selector) => (selector === '#confirm-dialog' ? dialog : {}),
  };
  t.after(() => delete globalThis.document);
  const { askTrash } = await import('../app/public/ui.js');

  const confirmed = askTrash('first');
  dialog.close('delete');
  assert.equal(await confirmed, true);

  const canceled = askTrash('second');
  dialog.close(); // Escape closes the dialog without setting a value
  assert.equal(await canceled, false);
});
