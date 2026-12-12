const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const bcrypt = require('bcryptjs');
const { Secret, TOTP } = require('otpauth');

const now = 1800000000000;
class TestDate extends Date { static now() { return now; } }
const strip = source => source.replace(/^import .*$/gm, '').replace(/^export const /gm, 'var ').replace(/^export /gm, '');

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(`${__dirname}/../../migrations/admin-mfa/0001_state.sql`, 'utf8'));
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return { bind(...args) { return { async first() { return statement.get(...args) || null; } }; } };
    }
  };
  const kv = initial => {
    const data = new Map(initial);
    return {
      data,
      async get(key) { return data.get(key) || null; },
      async put(key, value) { data.set(key, value); },
      async delete(key) { data.delete(key); },
      async list() { return { keys: [], list_complete: true }; }
    };
  };
  const secret = Secret.fromUTF8('01234567890123456789').base32;
  const env = {
    ADMIN_MFA_REQUIRED: 'true', ADMIN_MFA_SECRET: secret, ADMIN_MFA_DB: db,
    MEMORIAL_PASSWORDS: kv([['__admin__', bcrypt.hashSync('password', 4)]]),
    ADMIN_SESSIONS: kv(), RATE_LIMIT: kv()
  };
  const auth = { crypto, TextEncoder, Uint8Array, Date: TestDate, URL, bcrypt, console };
  runInNewContext(strip(readFileSync(`${__dirname}/../lib/auth.js`, 'utf8')), auth);
  const mfa = { TOTP, Date: TestDate };
  runInNewContext(strip(readFileSync(`${__dirname}/../lib/admin-mfa.js`, 'utf8')), mfa);
  const context = { Response, URL, console, ...auth, verifyAdminMfa: mfa.verifyAdminMfa };
  runInNewContext(strip(readFileSync(`${__dirname}/password.js`, 'utf8')), context);
  const pet = { Response, URL, ...auth };
  runInNewContext(strip(readFileSync(`${__dirname}/pet-password.js`, 'utf8')), pet);
  const santa = { Response, URL, console, ...auth };
  runInNewContext(strip(readFileSync(`${__dirname}/../xmasletters/_middleware.js`, 'utf8')), santa);
  async function login(body, origin = 'https://vi-key.uk') {
    return context.onRequestPost({
      request: new Request('https://vi-key.uk/api/password', {
        method: 'POST', headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ action: 'verify', id: '__admin__', password: 'password', ...body })
      }),
      env
    });
  }
  const code = new TOTP({ secret, period: 30, digits: 6 }).generate({ timestamp: now });
  return { sqlite, env, auth, pet, santa, login, code };
}

test('admin login requires both factors and invalidates old or rotated sessions', async t => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  await f.env.ADMIN_SESSIONS.put('old', JSON.stringify({ userId: '__admin__', expiresAt: now + 60000 }));
  assert.equal(await f.auth.validateSession(f.env, 'old'), null);
  const prompt = await f.login({});
  assert.equal(prompt.status, 401);
  assert.equal((await prompt.json()).mfaRequired, true);
  assert.equal(f.env.ADMIN_SESSIONS.data.size, 1);
  assert.equal((await f.login({ code: f.code }, 'https://evil.example')).status, 403);
  const response = await f.login({ code: f.code });
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.ok(await f.auth.validateSession(f.env, session.sessionToken));
  assert.equal((await f.login({ code: f.code })).status, 401);
  f.env.ADMIN_MFA_SECRET = Secret.fromUTF8('different-20-byte-key').base32;
  assert.equal(await f.auth.validateSession(f.env, session.sessionToken), null);
});

test('concurrent use of one code succeeds only once', async t => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const responses = await Promise.all([f.login({ code: f.code }), f.login({ code: f.code })]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 401]);
});

test('password-only behavior stays available until MFA is enabled', async t => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  delete f.env.ADMIN_MFA_REQUIRED;
  const response = await f.login({});
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.ok(await f.auth.validateSession(f.env, session.sessionToken));
  f.env.ADMIN_MFA_REQUIRED = 'true';
  assert.equal(await f.auth.validateSession(f.env, session.sessionToken), null);
});

test('expired codes and short authenticator keys are rejected', async t => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const expired = new TOTP({ secret: f.env.ADMIN_MFA_SECRET }).generate({ timestamp: now - 90000 });
  assert.equal((await f.login({ code: expired })).status, 401);
  f.env.ADMIN_MFA_SECRET = Secret.fromUTF8('short').base32;
  assert.equal((await f.login({ code: f.code })).status, 503);
});

test('incorrect codes are globally limited and a missing database fails closed', async t => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const wrong = f.code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await f.login({ code: wrong })).status, 401);
  assert.equal((await f.login({ code: f.code })).status, 429);
  f.env.ADMIN_MFA_DB = null;
  assert.equal((await f.login({ code: f.code })).status, 503);
});

test('legacy pet and Santa admin authentication cannot bypass MFA', async t => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const response = await f.pet.onRequestPost({
    request: new Request('https://vi-key.uk/api/pet-password', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'verify', id: '__admin__', password: 'password' })
    }),
    env: f.env
  });
  assert.equal(response.status, 401);
  const cookie = new Request('https://vi-key.uk/xmasletters/admin', { headers: { cookie: 'auth___admin__=legacy' } });
  assert.equal(await f.auth.validateXmasAdminCookie(f.env, cookie), null);
  const redirect = await f.santa.onRequest({ request: cookie, env: f.env, next: () => new Response('allowed') });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), 'https://vi-key.uk/admin/');
});

test('a real MFA session reaches admin APIs while password-only sessions cannot', async t => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const signedIn = await f.login({ code: f.code });
  assert.equal(signedIn.status, 200);
  const { sessionToken } = await signedIn.json();
  await f.env.ADMIN_SESSIONS.put('old', JSON.stringify({ userId: '__admin__', expiresAt: now + 60000 }));

  const store = { async get() { return null; }, async put() {}, async delete() {},
    async list() { return { keys: [], list_complete: true }; } };
  Object.assign(f.env, {
    MEMORIAL_CONTENT: store, PET_CONTENT: store, CARD_CONTENT: store,
    FORM_SUBMISSIONS: store, XMAS_CONTENT: store, PAGE_PASSWORDS: store, STOCK_KV: store,
    CARD_PASSWORDS: store,
    LOSTFOUND_ADMIN: { async fetch() { return Response.json({ tags: [] }); } }
  });
  function handler(file) {
    const ctx = { Response, Headers, URL, Date: TestDate, console, ...f.auth,
      validInvitationId: () => true };
    runInNewContext(strip(readFileSync(`${__dirname}/${file}`, 'utf8')), ctx);
    return ctx;
  }
  const sections = [
    { file: 'content.js', action: 'list-content' },
    { file: 'pet-content.js', action: 'list-content' },
    { file: 'card-content.js', action: 'list-content' },
    { file: 'rsvp.js', action: 'list-invitations' },
    { file: '../xmasletters/api/content.js', action: 'list-content', cookie: true },
    { file: 'submissions.js', method: 'GET', cookie: true },
    { file: 'menu-appearance.js', body: { logo: '', colours: {
      background: '#121212', card: '#1e1e1e', hover: '#2a2a2a', panel: '#181818',
      text: '#ffffff', muted: '#b3b3b3', border: '#333333', accent: '#e50914',
      price: '#ffb703', footer: '#121a1c'
    } } },
    { file: 'admin.js', method: 'GET' },
    { file: 'lostfound-admin.js', method: 'GET', query: '?action=tags' }
  ];
  for (const section of sections) {
    const ctx = handler(section.file);
    const method = section.method || 'POST';
    const call = token => {
      const request = new Request(`https://vi-key.uk/api/test${section.query || ''}`, {
        method,
        headers: { origin: 'https://vi-key.uk', 'content-type': 'application/json',
          ...(section.cookie ? { cookie: `admin_session=${token}` } : { 'x-admin-session': token }) },
        ...(method === 'POST' ? { body: JSON.stringify(section.body || { action: section.action }) } : {})
      });
      return (ctx.onRequest || (method === 'GET' ? ctx.onRequestGet : ctx.onRequestPost))({ request, env: f.env });
    };
    assert.equal((await call('old')).status, 401, `${section.file} accepted an old session`);
    const response = await call(sessionToken);
    assert.equal(response.status, 200, `${section.file} failed for an MFA session`);
  }
  f.env.ADMIN_MFA_SECRET = Secret.fromUTF8('different-20-byte-key').base32;
  const ctx = handler('lostfound-admin.js');
  const revoked = await ctx.onRequest({ env: f.env, request: new Request(
    'https://vi-key.uk/api/lostfound-admin?action=tags',
    { headers: { origin: 'https://vi-key.uk', 'x-admin-session': sessionToken } }
  ) });
  assert.equal(revoked.status, 401);
});
