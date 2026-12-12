const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function page(hub = true) {
  const elements = {};
  const element = id => elements[id] ||= {
    hidden: id === 'mfaField', value: '', textContent: '', required: false,
    addEventListener(name, fn) { this[name] = fn; },
    focus() { this.focused = true; },
    querySelector() { return this.button ||= {}; },
    reset() {}
  };
  element('password').value = 'synthetic-password';
  const data = new Map();
  const sessionStorage = { setItem(k, v) { data.set(k, v); }, getItem(k) { return data.get(k) || null; }, removeItem(k) { data.delete(k); } };
  const document = {
    getElementById(id) { return !hub && (id === 'mfaField' || id === 'mfaCode') ? null : element(id); },
    dispatchEvent() {}
  };
  const window = { location: { assign(path) { this.path = path; } } };
  const requests = [];
  async function fetch(path, options) {
    requests.push({ path, payload: JSON.parse(options.body) });
    if (path === '/api/admin-session') return Response.json({ success: true });
    if (!requests.at(-1).payload.code) return Response.json({ success: false, mfaRequired: true, error: 'Enter your authenticator code.' }, { status: 401 });
    return Response.json({ success: true, sessionToken: 'synthetic-token', expiresAt: Date.now() + 60000 });
  }
  runInNewContext(readFileSync(`${__dirname}/admin.js`, 'utf8'), {
    document, window, sessionStorage, fetch, Date, CustomEvent: class { constructor(type, data) { this.detail = data.detail; } }
  });
  return { element, data, requests, window, submit: () => element('loginForm').submit({ preventDefault() {} }) };
}

test('hub asks for a code and submits it before displaying the admin sections', async () => {
  const p = page();
  await p.submit();
  assert.equal(p.element('mfaField').hidden, false);
  assert.equal(p.element('mfaCode').required, true);
  assert.equal(p.data.size, 0);
  p.element('mfaCode').value = '123456';
  await p.submit();
  assert.equal(p.requests[1].payload.code, '123456');
  assert.equal(p.data.get('adminSessionToken'), 'synthetic-token');
  assert.equal(p.element('sections').hidden, false);
});

test('direct admin pages send two-factor login to the shared hub', async () => {
  const p = page(false);
  await p.submit();
  assert.equal(p.window.location.path, '/admin/');
});
