const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, unlinkSync, rmdirSync, statSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { TOTP } = require('otpauth');

test('setup creates a private key and verifies only the matching app code', t => {
  const dir = mkdtempSync(join(tmpdir(), 'admin-mfa-'));
  const path = join(dir, 'key');
  t.after(() => { unlinkSync(path); rmdirSync(dir); });
  const run = (action, input = '') => spawnSync(process.execPath, [`${__dirname}/admin-mfa-setup.mjs`, action, path], { input, encoding: 'utf8' });
  assert.equal(run('create').status, 0);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.notEqual(run('create').status, 0);
  const key = readFileSync(path, 'utf8').trim();
  const code = new TOTP({ secret: key }).generate();
  assert.equal(run('verify', code).status, 0);
  assert.notEqual(run('verify', code === '000000' ? '000001' : '000000').status, 0);
});
