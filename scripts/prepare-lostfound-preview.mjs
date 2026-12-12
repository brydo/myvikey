import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [workerConfigPath, namespaceId] = process.argv.slice(2);
if (!workerConfigPath || !/^[a-f0-9]{32}$/.test(namespaceId || '')) {
  throw new Error('Provide the isolated Worker config path and test KV namespace ID.');
}
const worker = JSON.parse(readFileSync(workerConfigPath, 'utf8'));
if (!/^vikey-lf-preview-[a-f0-9]{16}$/.test(worker.name) ||
    worker.workers_dev !== false || worker.routes ||
    worker.d1_databases?.length !== 1 ||
    worker.d1_databases[0].database_name !== 'vikey-lostfound-admin-test' ||
    worker.d1_databases[0].database_id !== '9e0a04be-0a60-4001-b303-a0be1ab2b4d9' ||
    worker.vars?.PUBLIC_BASE_URL !== 'https://example.invalid') {
  throw new Error('The Worker configuration does not match the isolated test setup.');
}

const destination = resolve(workerConfigPath) + '.pages';
mkdirSync(destination, { mode: 0o700 });
for (const dir of ['public/admin', 'functions/api', 'functions/lib']) {
  mkdirSync(join(destination, dir), { recursive: true, mode: 0o700 });
}
for (const file of ['admin.css', 'admin.js', 'lostfound.css']) {
  copyFileSync(join(root, 'admin', file), join(destination, 'public/admin', file));
}
for (const file of ['password.js', 'admin-session.js', 'lostfound-admin.js']) {
  copyFileSync(join(root, 'functions/api', file), join(destination, 'functions/api', file));
}

function replaceExactly(text, from, to, count = 1) {
  if (text.split(from).length - 1 !== count) throw new Error(`Unexpected preview source: ${from}`);
  return text.replaceAll(from, to);
}
const origin = `https://${worker.name}.pages.dev`;
const auth = readFileSync(join(root, 'functions/lib/auth.js'), 'utf8');
writeFileSync(join(destination, 'functions/lib/auth.js'),
  replaceExactly(auth, "'https://vi-key.uk'", JSON.stringify(origin), 2));
let html = readFileSync(join(root, 'admin/lostfound.html'), 'utf8');
html = replaceExactly(html, '<h1>Lost &amp; Found tags</h1>',
  '<h1>TEST ONLY: Lost &amp; Found tags</h1><p>This preview uses dummy tags only. CSV links do not work; do not write them to tags.</p>');
html = replaceExactly(html, '<nav class="links"><a href="/admin/">Back to admin</a></nav>', '');
html = replaceExactly(html, 'Changes affect the live tag database.', 'Changes affect only the separate test database.');
writeFileSync(join(destination, 'public/admin/lostfound.html'), html);
const script = readFileSync(join(root, 'admin/lostfound.js'), 'utf8');
writeFileSync(join(destination, 'public/admin/lostfound.js'),
  replaceExactly(script, 'tags in the live database?', 'dummy tags in the test database?'));
symlinkSync(join(root, 'node_modules'), join(destination, 'node_modules'), 'dir');

const password = randomBytes(18).toString('base64url');
writeFileSync(join(destination, 'password'), password + '\n', { mode: 0o600 });
writeFileSync(join(destination, 'admin-hash'), bcrypt.hashSync(password, 12), { mode: 0o600 });
writeFileSync(join(destination, 'wrangler.json'), JSON.stringify({
  name: worker.name,
  compatibility_date: '2025-01-01',
  pages_build_output_dir: './public',
  services: [{ binding: 'LOSTFOUND_ADMIN', service: worker.name, entrypoint: 'TagAdmin' }],
  kv_namespaces: ['MEMORIAL_PASSWORDS', 'ADMIN_SESSIONS', 'RATE_LIMIT'].map(binding => ({
    binding, id: namespaceId,
  })),
}, null, 2));
console.log(`Test-only preview files prepared in ${destination}`);
