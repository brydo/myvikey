import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { Secret } from 'otpauth';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [wrangler, databaseId, namespaceId, destination = '/tmp/vikey-admin-mfa-preview'] = process.argv.slice(2);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
if (!wrangler || !uuid.test(databaseId || '') || !/^[a-f0-9]{32}$/.test(namespaceId || '') ||
    databaseId === 'e27b032f-7d2f-43fe-b7a0-28ccefa52469') {
  throw new Error('Provide Wrangler, the separate test database UUID and test namespace ID.');
}
const database = 'vikey-admin-mfa-test';
function command(args) {
  const result = spawnSync(wrangler, args, { cwd: root, encoding: 'utf8', env: { ...process.env, CI: '1' } });
  if (result.error || result.status !== 0) throw new Error(`Test resource verification failed: ${result.stderr || result.error?.message}`);
  return JSON.parse(result.stdout);
}
const info = command(['d1', 'info', database, '--json']);
if (info.name !== database || info.uuid !== databaseId) throw new Error('Test database name or UUID does not match.');
const namespaces = command(['kv', 'namespace', 'list']);
const testNamespace = namespaces.find(item => item.id === namespaceId);
if (testNamespace?.title !== `vikey-admin-mfa-test-sessions-${databaseId.slice(0, 8)}`) {
  throw new Error('The KV namespace is not the matching test-only namespace.');
}
if (command(['kv', 'key', 'list', '--namespace-id', namespaceId, '--remote']).length) {
  throw new Error('The test namespace is not empty. No preview files were created.');
}
const state = command(['d1', 'execute', database, '--remote', '--json', '--command',
  'SELECT last_step, attempts FROM admin_mfa_state WHERE id = 1']);
if (state.length !== 1 || state[0].results?.length !== 1 ||
    state[0].results[0].last_step !== -1 || state[0].results[0].attempts !== 0) {
  throw new Error('The test database is not in its initial state. No preview files were created.');
}

const dir = resolve(destination);
mkdirSync(dir, { mode: 0o700 });
for (const path of ['public/admin', 'functions/api', 'functions/lib']) {
  mkdirSync(join(dir, path), { recursive: true, mode: 0o700 });
}
for (const file of ['admin.css', 'admin.js']) copyFileSync(join(root, 'admin', file), join(dir, 'public/admin', file));
for (const file of ['password.js', 'admin-session.js']) {
  copyFileSync(join(root, 'functions/api', file), join(dir, 'functions/api', file));
}
copyFileSync(join(root, 'functions/lib/admin-mfa.js'), join(dir, 'functions/lib/admin-mfa.js'));

function replaceExactly(text, from, to, count = 1) {
  if (text.split(from).length - 1 !== count) throw new Error(`Unexpected preview source: ${from}`);
  return text.replaceAll(from, to);
}
const name = `vikey-admin-mfa-preview-${randomBytes(8).toString('hex')}`;
const origin = `https://${name}.pages.dev`;
const auth = readFileSync(join(root, 'functions/lib/auth.js'), 'utf8');
writeFileSync(join(dir, 'functions/lib/auth.js'), replaceExactly(auth, "'https://vi-key.uk'", JSON.stringify(origin), 2));
let html = readFileSync(join(root, 'admin/index.html'), 'utf8');
html = replaceExactly(html, '<h1>🔒 V I Key Admin</h1>',
  '<h1>TEST ONLY: Admin two-factor login</h1><p>This isolated preview uses synthetic credentials and does not access live data.</p>');
const nav = html.match(/<nav class="links">[\s\S]*?<\/nav>/g);
if (!nav || nav.length !== 1) throw new Error('Unexpected admin navigation in preview source.');
html = html.replace(nav[0], '<p>Sign-in succeeded. Other admin sections are not part of this test preview.</p>');
writeFileSync(join(dir, 'public/admin/index.html'), html);
symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir');

const password = randomBytes(18).toString('base64url');
const secret = new Secret({ size: 20 }).base32;
for (const [file, value] of [['password', password + '\n'], ['test-key', secret + '\n'], ['admin-hash', bcrypt.hashSync(password, 12)]]) {
  writeFileSync(join(dir, file), value, { mode: 0o600, flag: 'wx' });
}
writeFileSync(join(dir, 'wrangler.json'), JSON.stringify({
  name, compatibility_date: '2025-01-01', pages_build_output_dir: './public',
  d1_databases: [{ binding: 'ADMIN_MFA_DB', database_name: database, database_id: databaseId }],
  kv_namespaces: ['MEMORIAL_PASSWORDS', 'ADMIN_SESSIONS', 'RATE_LIMIT'].map(binding => ({ binding, id: namespaceId })),
  vars: { ADMIN_MFA_REQUIRED: 'true', ADMIN_MFA_SECRET: secret }
}, null, 2), { mode: 0o600, flag: 'wx' });
console.log(`Isolated preview prepared in ${dir}. Project name: ${name}`);
