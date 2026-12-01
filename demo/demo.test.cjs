const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

function loadDemo() {
  const html = readFileSync(`${__dirname}/index.html`, 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const nodes = {};
  function node(id) {
    if (nodes[id]) return nodes[id];
    const classes = new Set(id === 'demo-msg' ? ['hidden'] : []);
    nodes[id] = {
      required: false, value: 'pet', handlers: {}, scrolls: 0,
      classList: {
        add(name) { classes.add(name); },
        remove(name) { classes.delete(name); },
        contains(name) { return classes.has(name); },
        toggle(name, force) {
          const add = force === undefined ? !classes.has(name) : force;
          if (add) classes.add(name);
          else classes.delete(name);
          return add;
        }
      },
      addEventListener(event, fn) { this.handlers[event] = fn; },
      scrollIntoView() { this.scrolls++; }
    };
    return nodes[id];
  }
  const form = node('form');
  const kind = node('kind');
  const needs = node('needs');
  const petOnly = node('pet-only');
  const document = {
    getElementById: node,
    querySelector: selector => selector === 'form.card' ? form : null,
    querySelectorAll: selector => selector === '.pet-only' ? [petOnly] : []
  };
  runInNewContext(script, { document });
  return { html, form, kind, needs, petOnly, message: node('demo-msg') };
}

test('demo mirrors the tag activation form and prevents live activation', () => {
  const { html } = loadDemo();
  assert.match(html, /<title>Activate your tag · V I Key®<\/title>/);
  assert.match(html, /<h1>Activate your V I Key® tag<\/h1>/);
  assert.match(html, /class="okmsg hidden" id="demo-msg" role="status"/);
  assert.match(html, /action="\/found\/bykhcd4wqnuv\/claim"/);
  assert.match(html, /<div class="pet-only">/);
  assert.match(html, /name="revealMode" value="always" checked/);
  assert.match(html, /name="revealMode" value="lostonly"/);
  assert.match(html, /https:\/\/vi-key\.uk\/privacy\//);
});

test('demo makes care needs optional for items and prevents activation on submit', () => {
  const { form, kind, needs, petOnly, message } = loadDemo();
  assert.equal(message.classList.contains('hidden'), true);
  assert.equal(needs.required, true);
  assert.equal(petOnly.classList.contains('hidden'), false);

  kind.value = 'item';
  kind.handlers.change();
  assert.equal(needs.required, false);
  assert.equal(petOnly.classList.contains('hidden'), true);

  kind.value = 'pet';
  kind.handlers.change();
  assert.equal(needs.required, true);
  assert.equal(petOnly.classList.contains('hidden'), false);

  let prevented = false;
  form.handlers.submit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(message.classList.contains('hidden'), false);
  assert.equal(message.scrolls, 1);
});
