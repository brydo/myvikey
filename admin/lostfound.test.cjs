const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function page(fetch, prompt = () => '') {
  const elements = {};
  function element(id) {
    return elements[id] ||= {
      hidden: id === 'sections', textContent: '', disabled: false, children: [],
      addEventListener(name, fn) { this[name] = fn; },
      replaceChildren() { this.children = []; this.textContent = ''; },
      append(...nodes) { this.children.push(...nodes); }
    };
  }
  const document = {
    getElementById: element,
    createElement() { return element(Symbol()); },
    addEventListener(name, fn) { this[name] = fn; }
  };
  const window = { prompt };
  runInNewContext(readFileSync(`${__dirname}/lostfound.js`, 'utf8'), {
    document, fetch, sessionStorage: { getItem() { return 'test-session'; } },
    Date, URL, setTimeout, window
  });
  element('sections').hidden = false;
  const button = element('refreshBatches');
  return { element, document, window, button, click: () => button.click({ currentTarget: button }) };
}

test('refreshing batches shows progress and confirms the updated list', async () => {
  let resolve;
  const requests = [];
  const p = page((path, options) => {
    requests.push({ path, options });
    return new Promise(r => { resolve = r; });
  });
  const pending = p.click();
  assert.equal(p.button.disabled, true);
  assert.equal(p.element('batchStatus').textContent, 'Refreshing batches…');
  assert.equal(requests[0].path, '/api/lostfound-admin?action=batches');
  assert.equal(requests[0].options.cache, 'no-store');
  resolve(Response.json({ batches: [] }));
  await pending;
  assert.equal(p.element('batches').textContent, 'No web-created batches yet.');
  assert.equal(p.element('batchStatus').textContent, 'Batch list refreshed.');
  assert.equal(p.button.disabled, false);
});

test('batch creation accepts 1000 tags and rejects 1001', async () => {
  const requests = [];
  const p = page(async (path, options) => {
    requests.push({ path, options });
    if (path.endsWith('create')) return Response.json({ tag_count: 1000 });
    return Response.json(path.endsWith('batches') ? { batches: [] } : { tags: [] });
  });
  p.element('count').value = '1001';
  p.element('kind').value = 'pet';
  await p.element('createBatch').submit({ preventDefault() {} });
  assert.equal(p.element('status').textContent, 'Choose a whole number between 1 and 1000.');
  assert.equal(requests.length, 0);

  p.element('count').value = '1000';
  p.element('createBatch').querySelector = () => ({ disabled: false });
  p.window.confirm = () => true;
  await p.element('createBatch').submit({ preventDefault() {}, currentTarget: p.element('createBatch') });
  assert.deepEqual(JSON.parse(requests[0].options.body), { count: 1000, kind: 'pet' });
  assert.match(p.element('status').textContent, /Created 1000 pet tags/);
});

test('a failed refresh reports the error beside the batch list', async () => {
  const p = page(async () => Response.json({ error: 'Please sign in again.' }, { status: 401 }));
  await p.click();
  assert.equal(p.element('batchStatus').textContent, 'Could not refresh batches: Please sign in again.');
  assert.equal(p.button.disabled, false);
});

test('refresh replaces the list with returned web-created batches', async () => {
  const p = page(async () => Response.json({
    batches: [{ id: 'synthetic', created_at: '2026-01-01T00:00:00Z', tag_count: 10 }]
  }));
  p.element('batches').textContent = 'Old list';
  await p.click();
  assert.equal(p.element('batches').textContent, '');
  assert.equal(p.element('batches').children.length, 1);
  assert.match(p.element('batches').children[0].textContent, /10 tags/);
  assert.equal(p.element('batchStatus').textContent, 'Batch list refreshed.');
});

test('signing out during refresh does not display stale results', async () => {
  let resolve;
  const p = page(() => new Promise(r => { resolve = r; }));
  const pending = p.click();
  p.element('sections').hidden = true;
  p.document['admin-session-change']({ detail: { signedIn: false } });
  resolve(Response.json({ batches: [] }));
  await pending;
  assert.equal(p.element('batchStatus').textContent, '');
  assert.equal(p.element('batches').textContent, '');
  assert.equal(p.button.disabled, false);
});

test('removing a saved batch needs the exact typed confirmation', async () => {
  const id = 'abcdefghijklmnopqrstuv';
  const requests = [];
  let answer = 'REMOVE wrong';
  const p = page(async (path, options) => {
    requests.push({ path, options });
    return Response.json(path.endsWith('batches')
      ? { batches: [{ id, created_at: 0, tag_count: 1 }] } : { removed: true });
  }, () => answer);
  await p.click();
  const remove = p.element('batches').children[0].children.find(c => c.textContent === 'Remove saved copy');
  await remove.click();
  assert.deepEqual(requests.map(r => r.path), ['/api/lostfound-admin?action=batches']);
  answer = `REMOVE ${id}`;
  await remove.click();
  const removal = requests.find(r => r.path === '/api/lostfound-admin?action=removebatch');
  assert.equal(removal.options.method, 'POST');
  assert.deepEqual(JSON.parse(removal.options.body), { id, confirm: answer });
  assert.equal(p.element('status').textContent, 'Saved batch copy removed.');
});

test('a failed refresh after removal reports that the saved copy was removed', async () => {
  const id = 'abcdefghijklmnopqrstuv';
  let listRequests = 0;
  const p = page(async path => {
    if (path.endsWith('batches')) {
      if (++listRequests > 1) return Response.json({ error: 'List unavailable.' }, { status: 503 });
      return Response.json({ batches: [{ id, created_at: 0, tag_count: 1 }] });
    }
    return Response.json({ removed: true });
  }, () => `REMOVE ${id}`);
  await p.click();
  await p.element('batches').children[0].children.find(c => c.textContent === 'Remove saved copy').click();
  assert.match(p.element('status').textContent, /Saved batch copy removed, but the list could not be refreshed: List unavailable/);
});
