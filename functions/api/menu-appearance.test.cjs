const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function app() {
  const values = new Map();
  const env = { CARD_PASSWORDS: {
    async get(key) { return values.get(key) || null; },
    async put(key, value) { values.set(key, value); }
  } };
  const ctx = {
    Response, atob,
    validateSameOriginMutation: (request) => request.headers.get('origin') === 'https://vi-key.uk',
    validateSession: async (_env, token) => token === 'admin' ? { userId: '__admin__' } :
      token === 'other' ? { userId: 'other' } : null
  };
  const source = readFileSync(`${__dirname}/menu-appearance.js`, 'utf8')
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  runInNewContext(source, ctx);
  const get = () => ctx.onRequestGet({ env });
  const post = (body, token = 'admin', origin = 'https://vi-key.uk') => ctx.onRequestPost({
    env, request: new Request('https://vi-key.uk/api/menu-appearance', {
      method: 'POST', headers: { 'content-type': 'application/json', origin, 'x-admin-session': token },
      body: JSON.stringify(body)
    })
  });
  return { get, post, values, env };
}

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';

test('defaults, saved colours and logo, and restored defaults are public', async () => {
  const a = app();
  const defaults = (await (await a.get()).json()).appearance;
  assert.equal(defaults.colours.background, '#121212');
  assert.equal(defaults.logo, '');
  const changed = { colours: { ...defaults.colours, background: '#ABCDEF' }, logo: png };
  assert.equal((await a.post(changed)).status, 200);
  const saved = (await (await a.get()).json()).appearance;
  assert.equal(saved.colours.background, '#abcdef');
  assert.equal(saved.logo, png);
  assert.equal((await a.post(defaults)).status, 200);
  assert.deepEqual((await (await a.get()).json()).appearance, defaults);
});

test('only same-origin admins can save; invalid colours and images are rejected', async () => {
  const a = app();
  const defaults = (await (await a.get()).json()).appearance;
  assert.equal((await a.post(defaults, '')).status, 401);
  assert.equal((await a.post(defaults, 'other')).status, 401);
  assert.equal((await a.post(defaults, 'admin', 'https://evil.example')).status, 403);
  assert.equal((await a.post({ ...defaults, colours: { ...defaults.colours, text: 'red' } })).status, 400);
  assert.equal((await a.post({ ...defaults, logo: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400);
  assert.equal((await a.post({ ...defaults, logo: 'data:image/png;base64,AAAA' })).status, 400);
  assert.equal(a.values.size, 0);
});

test('missing storage is reported rather than silently saving', async () => {
  const a = app();
  delete a.env.CARD_PASSWORDS;
  assert.equal((await a.get()).status, 503);
  assert.equal((await a.post({})).status, 503);
});
