const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const context = { URL, Response, Headers };
runInNewContext(readFileSync(`${__dirname}/_middleware.js`, 'utf8')
  .replace('export async function', 'async function'), context);

test('Lost & Found and its banner are served on Pages previews', async () => {
  for (const path of ['/lostandfound', '/lostandfound/', '/lostandfound/banner.webp']) {
    const response = await context.onRequest({
      request: new Request(`https://abc123.myvikey.pages.dev${path}`),
      next: () => new Response('preview', { headers: { 'content-type': 'text/plain' } }),
    });
    assert.equal(await response.text(), 'preview');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(response.headers.get('content-type'), 'text/plain');
  }
});

test('other Pages requests continue redirecting to the canonical host', async () => {
  for (const url of [
    'https://myvikey.pages.dev/lostandfound/?example=1',
    'https://abc123.myvikey.pages.dev/demo/?example=1',
    'https://another.pages.dev/lostandfound/?example=1',
  ]) {
    const response = await context.onRequest({
      request: new Request(url),
      next: () => { throw new Error('unexpected preview'); },
    });
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), `https://vi-key.uk${new URL(url).pathname}?example=1`);
  }
  const response = await context.onRequest({
    request: new Request('https://abc123.myvikey.pages.dev/lostandfound/', { method: 'POST' }),
    next: () => { throw new Error('unexpected preview'); },
  });
  assert.equal(response.status, 301);
});

test('the canonical site is served normally', async () => {
  const response = await context.onRequest({
    request: new Request('https://vi-key.uk/lostandfound/'),
    next: () => new Response('live'),
  });
  assert.equal(await response.text(), 'live');
});
