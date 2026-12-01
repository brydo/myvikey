const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

function loadDemo() {
  const html = readFileSync(`${__dirname}/index.html`, 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const nodes = {};
  function node(id) {
    return nodes[id] ||= {
      hidden: false, required: false, value: 'pet', handlers: {}, scrolls: 0,
      classList: {
        add() {},
        remove() { nodes[id].hidden = false; },
        toggle(name, force) { nodes[id].hidden = force; }
      },
      addEventListener(event, fn) { this.handlers[event] = fn; },
      scrollIntoView() { this.scrolls++; }
    };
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

test('demo mirrors the tag activation form without its live claim endpoint', () => {
  const { html } = loadDemo();
  assert.match(html, /<title>Activate your tag · V I Key®<\/title>/);
  assert.match(html, /<h1>Activate your V I Key® tag<\/h1>/);
  assert.match(html, /action="\/found\/bykhcd4wqnuv\/claim"/);
  assert.match(html, /name="revealMode" value="always" checked/);
  assert.match(html, /name="revealMode" value="lostonly"/);
  assert.match(html, /https:\/\/vi-key\.uk\/privacy\//);
});

test('demo makes care needs optional for items and prevents activation on submit', () => {
  const { form, kind, needs, petOnly, message } = loadDemo();
  assert.equal(needs.required, true);
  assert.equal(petOnly.hidden, false);

  kind.value = 'item';
  kind.handlers.change();
  assert.equal(needs.required, false);
  assert.equal(petOnly.hidden, true);

  let prevented = false;
  form.handlers.submit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(message.hidden, false);
  assert.equal(message.scrolls, 1);
});
