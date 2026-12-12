const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

test('expanded preview verifies test resources and blocks mutations', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'admin-mfa-expanded-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, 'source'), target = join(dir, 'target'), wrangler = join(dir, 'wrangler');
  mkdirSync(source);
  const content = '681499510644482f87fbbc644c0a3fe4', session = '88b16af21a3f4c30b3b35667120855cb';
  writeFileSync(join(source, 'wrangler.json'), JSON.stringify({
    name: 'vikey-admin-mfa-preview-84fe8ec48af8e6a4', compatibility_date: '2025-01-01',
    pages_build_output_dir: './public', vars: { ADMIN_MFA_REQUIRED: 'true', ADMIN_MFA_SECRET: 'synthetic' },
    d1_databases: [{ binding: 'ADMIN_MFA_DB', database_name: 'vikey-admin-mfa-test', database_id: '2f1f7c6c-f16c-43cc-885d-3978e1f7c05d' }],
    kv_namespaces: ['MEMORIAL_PASSWORDS', 'ADMIN_SESSIONS', 'RATE_LIMIT'].map(binding => ({ binding, id: session }))
  }));
  writeFileSync(wrangler, `#!/usr/bin/env node
const a=process.argv.slice(2);let v;
if(a[0]==='kv'&&a[1]==='namespace')v=[{id:'${session}',title:'vikey-admin-mfa-test-sessions-2f1f7c6c'},{id:'${content}',title:'vikey-admin-mfa-test-content-2f1f7c6c'}];
else if(a[0]==='kv'&&a[1]==='key')v=[];
else if(a[0]==='d1')v={uuid:'2f1f7c6c-f16c-43cc-885d-3978e1f7c05d',name:'vikey-admin-mfa-test'};
else if(a[0]==='deployments')v=[{versions:[{version_id:'e0fce67e-85c1-4407-a49c-071068a3a240',percentage:100}]}];
else if(a[0]==='versions')v={resources:{bindings:[{type:'d1',name:'DB',database_id:process.env.BAD_DB?'production':'9e0a04be-0a60-4001-b303-a0be1ab2b4d9'}]}};
else process.exit(1);console.log(JSON.stringify(v));
`, { mode: 0o700 });
  const run = extra => spawnSync(process.execPath, [`${__dirname}/expand-admin-mfa-preview.mjs`, wrangler, source, content, target],
    { encoding: 'utf8', env: { ...process.env, ...extra } });
  assert.notEqual(run({ BAD_DB: '1' }).status, 0);
  const result = run({});
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(readFileSync(join(target, 'wrangler.json'), 'utf8'));
  assert.equal(config.services[0].service, 'vikey-lf-preview-f39680f6fea0af3a');
  assert.equal(config.services[0].entrypoint, 'TagAdmin');
  const middleware = {};
  runInNewContext(readFileSync(join(target, 'functions/_middleware.js'), 'utf8').replace('export async function', 'async function'),
    Object.assign(middleware, { URL, Response, Headers }));
  const request = (path, method, body) => middleware.onRequest({
    request: new Request('https://preview.example' + path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }),
    next: () => new Response('allowed')
  });
  assert.equal((await request('/api/admin?action=reset', 'GET')).status, 403);
  assert.equal((await request('/api/admin?action=set&tag=tag1&value=2', 'HEAD')).status, 403);
  assert.equal((await request('/api/password', 'POST', { action: 'verify' })).status, 200);
  assert.equal((await request('/api/lostfound-admin?action=create', 'POST', { action: 'create' })).status, 403);
  assert.equal((await request('/api/card-owner', 'POST', { action: 'list-owners' })).status, 200);
  assert.equal((await request('/api/card-owner', 'POST', { action: 'create-batch' })).status, 403);
  assert.equal((await request('/api/submissions?id=test', 'DELETE')).status, 403);
  assert.equal((await request('/xmasletters/admin.html', 'POST', { action: 'verify' })).status, 403);
  assert.match(readFileSync(join(target, 'public/admin/index.html'), 'utf8'), /TEST ONLY/);
  if (process.env.PREVIEW_WRANGLER) {
    const build = spawnSync(process.env.PREVIEW_WRANGLER, ['pages', 'functions', 'build', 'functions', '--outdir', join(dir, 'build')],
      { cwd: target, encoding: 'utf8', env: { ...process.env, CI: '1' } });
    assert.equal(build.status, 0, build.stderr || build.stdout);
  }
});
