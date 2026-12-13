const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function app() {
  const calls = [];
  const ctx = {
    Response, Headers, URL, console,
    validateSameOriginMutation: (request) => request.headers.get('origin') === 'https://vi-key.uk',
    validateSession: async (_env, token) => token === 'admin' ? { userId: '__admin__' } :
      token === 'other' ? { userId: 'other' } : null,
  };
  const source = readFileSync(`${__dirname}/lostfound-admin.js`, 'utf8')
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  runInNewContext(source, ctx);
  const env = { LOSTFOUND_ADMIN: { async fetch(url, options) {
    calls.push({ url, options });
    return new Response('ok', { headers: { 'Content-Type': 'text/csv' } });
  } } };
  const call = (action, { token = 'admin', origin = 'https://vi-key.uk', method = 'GET', body } = {}) =>
    ctx.onRequest({ env, request: new Request(`https://vi-key.uk/api/lostfound-admin?action=${action}`, {
      method, headers: { origin, 'x-admin-session': token }, body
    }) });
  return { env, calls, call };
}

test('only same-origin admin sessions can access the internal service', async () => {
  const a = app();
  assert.equal((await a.call('tags', { token: '' })).status, 401);
  assert.equal((await a.call('tags', { token: 'other' })).status, 401);
  assert.equal((await a.call('tags', { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal(a.calls.length, 0);
  assert.equal((await a.call('tags')).status, 200);
  assert.equal(a.calls[0].url, 'https://lostfound-admin.internal/tags');
});

test('only known actions and valid batch identifiers are forwarded', async () => {
  const a = app();
  assert.equal((await a.call('download&id=../../tags')).status, 400);
  assert.equal((await a.call('create', { method: 'GET' })).status, 400);
  assert.equal((await a.call('create', { method: 'POST', body: 'x'.repeat(1025) })).status, 413);
  assert.equal(a.calls.length, 0);
  const response = await a.call('download&id=abcdefghijklmnopqrstuv');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store, private');
  assert.equal(a.calls[0].url, 'https://lostfound-admin.internal/batches/abcdefghijklmnopqrstuv');
});

test('removing a saved batch is POST-only and forwarded to the batch delete route', async () => {
  const a = app();
  assert.equal((await a.call('removebatch')).status, 400);
  assert.equal((await a.call('removebatch', { method: 'POST', body: 'x'.repeat(1025) })).status, 413);
  assert.equal(a.calls.length, 0);
  assert.equal((await a.call('removebatch', { method: 'POST', body: '{}' })).status, 200);
  assert.equal(a.calls[0].url, 'https://lostfound-admin.internal/batches/delete');
});

test('unconfigured service reports an error without forwarding', async () => {
  const a = app();
  delete a.env.LOSTFOUND_ADMIN;
  assert.equal((await a.call('tags')).status, 503);
});
