import { readFile, writeFile } from 'node:fs/promises';
import { Secret, TOTP } from 'otpauth';

const [action, path] = process.argv.slice(2);
if (!path || !['create', 'verify'].includes(action)) {
  throw new Error('Usage: node scripts/admin-mfa-setup.mjs create|verify PRIVATE_KEY_FILE');
}
if (action === 'create') {
  const secret = new Secret({ size: 20 }).base32;
  await writeFile(path, secret + '\n', { mode: 0o600, flag: 'wx' });
  console.log('Authenticator key created in the private file.');
} else {
  const secret = (await readFile(path, 'utf8')).trim();
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const code = Buffer.concat(chunks).toString('utf8').trim();
  const totp = new TOTP({ secret, period: 30, digits: 6, algorithm: 'SHA1' });
  if (totp.secret.bytes.length < 20 || !/^\d{6}$/.test(code) || totp.validate({ token: code, window: 1 }) === null) {
    console.error('Authenticator verification failed. Check the key and your phone clock.');
    process.exitCode = 1;
  } else {
    console.log('Authenticator verified.');
  }
}
