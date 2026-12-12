const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const bcrypt = require('bcryptjs');

test('preview prepares only matching empty test resources and isolated credentials', t => {
  const dir = mkdtempSync(join(tmpdir(), 'admin-mfa-preview-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wrangler = join(dir, 'wrangler');
  const id = '11111111-2222-3333-4444-555555555555';
  const namespace = '11111111222222223333333344444444';
  writeFileSync(wrangler, `#!/usr/bin/env node
const args = process.argv.slice(2);
let value;
if (args[0] === 'd1' && args[1] === 'info') value = { name: process.env.BAD_DB ? 'vikey-lostfound-db' : 'vikey-admin-mfa-test', uuid: '${id}' };
else if (args[0] === 'kv' && args[1] === 'namespace') value = [{ id: '${namespace}', title: 'vikey-admin-mfa-test-sessions-11111111' }];
else if (args[0] === 'kv' && args[1] === 'key') value = process.env.KV_DIRTY ? [{ name: '__admin__' }] : [];
else if (args[0] === 'd1' && args[1] === 'execute') value = [{ results: [{ last_step: -1, attempts: 0 }] }];
else process.exit(1);
console.log(JSON.stringify(value));
`, { mode: 0o700 });
  const destination = join(dir, 'preview');
  const script = `${__dirname}/prepare-admin-mfa-preview.mjs`;
  const run = extra => spawnSync(process.execPath, [script, wrangler, id, namespace, destination], {
    encoding: 'utf8', env: { ...process.env, ...extra }
  });
  assert.notEqual(run({ BAD_DB: '1' }).status, 0);
  assert.notEqual(run({ KV_DIRTY: '1' }).status, 0);
  assert.equal(run({}).status, 0);
  const config = JSON.parse(readFileSync(join(destination, 'wrangler.json'), 'utf8'));
  assert.match(config.name, /^vikey-admin-mfa-preview-[a-f0-9]{16}$/);
  assert.equal(config.d1_databases[0].database_id, id);
  assert.equal(config.vars.ADMIN_MFA_REQUIRED, 'true');
  assert.equal(statSync(join(destination, 'password')).mode & 0o777, 0o600);
  assert.equal(bcrypt.compareSync(readFileSync(join(destination, 'password'), 'utf8').trim(),
    readFileSync(join(destination, 'admin-hash'), 'utf8')), true);
  assert.match(readFileSync(join(destination, 'public/admin/index.html'), 'utf8'), /TEST ONLY/);
  const auth = readFileSync(join(destination, 'functions/lib/auth.js'), 'utf8');
  assert.match(auth, new RegExp(`https://${config.name}\\.pages\\.dev`));
  assert.doesNotMatch(auth, /'https:\/\/vi-key\.uk'/);
});
