import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [wrangler, sourceArg, contentId, targetArg] = process.argv.slice(2);
const source = resolve(sourceArg || '/tmp/vikey-admin-mfa-preview');
const target = resolve(targetArg || '/tmp/vikey-admin-mfa-expanded');
const mfaDb = '2f1f7c6c-f16c-43cc-885d-3978e1f7c05d';
const sessionId = '88b16af21a3f4c30b3b35667120855cb';
const tagsWorker = 'vikey-lf-preview-f39680f6fea0af3a';
const tagsVersion = 'e0fce67e-85c1-4407-a49c-071068a3a240';
const tagsDb = '9e0a04be-0a60-4001-b303-a0be1ab2b4d9';
if (!wrangler || !/^[a-f0-9]{32}$/.test(contentId || '') || contentId === sessionId || target === source) {
  throw new Error('Provide Wrangler and a separate test content namespace.');
}
const original = JSON.parse(readFileSync(join(source, 'wrangler.json'), 'utf8'));
if (Object.keys(original).some(key => !['name', 'compatibility_date', 'pages_build_output_dir', 'vars', 'd1_databases', 'kv_namespaces'].includes(key)) ||
    original.name !== 'vikey-admin-mfa-preview-84fe8ec48af8e6a4' ||
    original.vars?.ADMIN_MFA_REQUIRED !== 'true' || !original.vars?.ADMIN_MFA_SECRET ||
    Object.keys(original.vars).some(key => !['ADMIN_MFA_REQUIRED', 'ADMIN_MFA_SECRET'].includes(key)) ||
    original.d1_databases?.length !== 1 || original.d1_databases[0].database_id !== mfaDb ||
    original.d1_databases[0].database_name !== 'vikey-admin-mfa-test' || original.d1_databases[0].binding !== 'ADMIN_MFA_DB' ||
    original.kv_namespaces?.length !== 3 ||
    !original.kv_namespaces.every(binding => binding.id === sessionId &&
      ['MEMORIAL_PASSWORDS', 'ADMIN_SESSIONS', 'RATE_LIMIT'].includes(binding.binding))) {
  throw new Error('The existing preview config is not the expected isolated MFA setup.');
}
function command(args) {
  const result = spawnSync(wrangler, args, { cwd: root, encoding: 'utf8', env: { ...process.env, CI: '1' } });
  if (result.error || result.status !== 0) throw new Error(`Test resource verification failed: ${result.stderr || result.error?.message}`);
  return JSON.parse(result.stdout);
}
const namespaces = command(['kv', 'namespace', 'list']);
for (const [id, title] of [
  [sessionId, 'vikey-admin-mfa-test-sessions-2f1f7c6c'],
  [contentId, 'vikey-admin-mfa-test-content-2f1f7c6c']
]) {
  if (namespaces.find(entry => entry.id === id)?.title !== title) throw new Error('Test namespace verification failed.');
}
if (command(['kv', 'key', 'list', '--namespace-id', contentId, '--remote']).length) {
  throw new Error('Test content namespace is not empty.');
}
const db = command(['d1', 'info', 'vikey-admin-mfa-test', '--json']);
if (db.uuid !== mfaDb || db.name !== 'vikey-admin-mfa-test') throw new Error('Test MFA database verification failed.');
const deployments = command(['deployments', 'list', '--name', tagsWorker, '--json']);
if (deployments[0]?.versions?.length !== 1 || deployments[0].versions[0].version_id !== tagsVersion ||
    deployments[0].versions[0].percentage !== 100) throw new Error('Test tag Worker deployment changed.');
const version = command(['versions', 'view', tagsVersion, '--name', tagsWorker, '--json']);
const databases = version.resources?.bindings?.filter(binding => binding.type === 'd1');
if (databases?.length !== 1 || databases[0].name !== 'DB' || databases[0].database_id !== tagsDb) {
  throw new Error('Test tag Worker database verification failed.');
}
if (existsSync(target)) throw new Error('Preview destination already exists; no files were changed.');
mkdirSync(target, { mode: 0o700 });
mkdirSync(join(target, 'public'));
for (const path of ['admin', 'memorials', 'foreverpets', 'xmasletters', 'xmas', 'stock-admin', 'mycard', 'rsvp', 'shared']) {
  cpSync(join(root, path), join(target, 'public', path), { recursive: true,
    filter: path => !path.endsWith('.test.cjs') });
}
cpSync(join(root, 'functions'), join(target, 'functions'), { recursive: true,
  filter: path => !path.endsWith('.test.cjs') });
mkdirSync(join(target, 'rsvp'));
for (const file of ['themes.js', 'menu.js', 'invitation-id.js']) {
  cpSync(join(root, 'rsvp', file), join(target, 'rsvp', file));
}
symlinkSync(join(root, 'node_modules'), join(target, 'node_modules'), 'dir');

const origin = `https://${original.name}.pages.dev`;
const authPath = join(target, 'functions/lib/auth.js');
let auth = readFileSync(authPath, 'utf8');
if (auth.split("'https://vi-key.uk'").length !== 3) throw new Error('Unexpected origin checks in auth source.');
auth = auth.replaceAll("'https://vi-key.uk'", JSON.stringify(origin));
writeFileSync(authPath, auth);
const santaPath = join(target, 'functions/xmasletters/_middleware.js');
const santa = readFileSync(santaPath, 'utf8');
if (!santa.includes("'https://vi-key.uk/admin/'")) throw new Error('Unexpected Santa admin redirect.');
writeFileSync(santaPath, santa.replace("'https://vi-key.uk/admin/'", JSON.stringify(origin + '/admin/')));
const htmlPath = join(target, 'public/admin/index.html');
const html = readFileSync(htmlPath, 'utf8');
if (!html.includes('<h1>🔒 V I Key Admin</h1>')) throw new Error('Unexpected admin page.');
writeFileSync(htmlPath, html.replace('<h1>🔒 V I Key Admin</h1>',
  '<h1>TEST ONLY: Admin preview</h1><p>Dummy data only. This preview is read-only and its sections share test storage. Do not follow links to the live site.</p>'));
writeFileSync(join(target, 'functions/_middleware.js'), `export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === '/api/admin' && url.searchParams.has('action'))
    return Response.json({ error: 'Test preview is read-only.' }, { status: 403 });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
      let body;
      try { body = await request.clone().json(); } catch { return Response.json({ error: 'Test preview is read-only.' }, { status: 403 }); }
      const actions = {
        '/api/password': ['verify'], '/api/pet-password': ['verify'],
        '/api/admin-session': ['start', 'end'],
        '/api/content': ['list-content', 'get-content'], '/api/pet-content': ['list-content', 'get-content'],
        '/api/card-content': ['list-content', 'get-content'], '/api/card-owner': ['list-owners'],
        '/api/card-sub': ['list'], '/api/rsvp': ['list', 'list-invitations', 'get-appearance'],
        '/xmasletters/api/content': ['list-content', 'get-content']
      };
      if (request.method !== 'POST' || !actions[url.pathname]?.includes(body.action))
        return Response.json({ error: 'Test preview is read-only.' }, { status: 403 });
  }
  const response = await next();
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', "connect-src 'self'; form-action 'self'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
`);
const bindings = ['MEMORIAL_CONTENT', 'PET_CONTENT', 'PET_PASSWORDS', 'CARD_PASSWORDS', 'CARD_CONTENT',
  'PAGE_PASSWORDS', 'XMAS_CONTENT', 'FORM_SUBMISSIONS', 'STOCK_KV'];
const config = {
  ...original,
  kv_namespaces: [...original.kv_namespaces, ...bindings.map(binding => ({ binding, id: contentId }))],
  services: [{ binding: 'LOSTFOUND_ADMIN', service: tagsWorker, entrypoint: 'TagAdmin' }]
};
writeFileSync(join(target, 'wrangler.json'), JSON.stringify(config, null, 2), { mode: 0o600 });
console.log(`Read-only test preview prepared in ${target}. Existing credentials are unchanged.`);
