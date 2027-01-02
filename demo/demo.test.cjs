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
    const classes = new Set();
    nodes[id] = {
      hidden: ['finder', 'manager', 'save-link', 'verify-email', 'recovery', 'lost-banner', 'lost-preview', 'finder-photo', 'finder-learn', 'manager-name-setting', 'contact-details', 'contact-owner', 'contact-call', 'contact-whatsapp', 'contact-sms', 'no-methods', 'contact-unavailable'].includes(id),
      required: false, checked: false, value: '', textContent: '', handlers: {},
      className: '', focused: false, scrolls: 0, src: '', alt: '', onerror: null,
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
      focus() { this.focused = true; },
      scrollIntoView() { this.scrolls++; }
    };
    return nodes[id];
  }

  const form = node('activation-form');
  const linkForm = node('link-confirm-form');
  linkForm.elements = { linkSaved: { checked: false, reportValidity() { this.reported = true; } } };
  const kind = node('kind');
  kind.value = 'pet';
  const methods = [{ value: 'call', checked: true }, { value: 'sms', checked: false }];
  const revealMode = { value: 'lostonly' };
  form.elements = {
    kind, needs: node('needs'), name: node('name'),
    desc: node('desc'), temper: node('temper'), note: node('note'),
    phone: node('phone'), hideNameUntilLost: node('hide-name')
  };
  Object.assign(form.elements, {
    name: { value: 'Milo' },
    desc: { value: 'Tabby cat' },
    temper: { value: 'Friendly' },
    note: { value: 'Please call if found.' },
    phone: { value: '07123456789' },
    photo: { files: [] }
  });
  form.reportValidity = () => true;
  form.querySelectorAll = selector => selector === '[name="methods"]:checked'
    ? methods.filter(method => method.checked)
    : [];
  form.querySelector = selector => selector === '[name="revealMode"]:checked' ? revealMode : null;

  const petOnly = node('pet-only');
  const shareButtons = Array.from({ length: 4 }, (_, i) => node(`share-${i}`));
  const document = {
    getElementById: node,
    querySelectorAll: selector => selector === '.pet-only' ? [petOnly] : selector === '[data-demo-share]' ? shareButtons : []
  };
  const location = { href: '/demo/' };
  function FileReader() {
    this.readAsDataURL = () => {
      this.result = 'data:image/png;base64,ZmFrZQ==';
      this.onload();
    };
  }
  runInNewContext(script, { document, window: { location, scrollTo() {} }, FileReader });

  return { html, form, linkForm, shareButtons, kind, methods, revealMode, petOnly, location, node };
}

test('demo notice stays above every view and activation cannot post to the live tag route', () => {
  const { html } = loadDemo();
  assert.match(html, /id="demo-notice" role="note"><strong>Demo only\.<\/strong>/);
  assert.ok(html.indexOf('id="demo-notice"') < html.indexOf('<section id="setup">'));
  assert.doesNotMatch(html, /id="code"/);
  assert.doesNotMatch(html, /claim code/i);
  assert.doesNotMatch(html, /DEMO1234/);
  assert.match(html, /<form class="card" id="activation-form" autocomplete="off">/);
  assert.match(html, /id="activate-tag" type="button"/);
  assert.doesNotMatch(html, /\baction="/);
  assert.doesNotMatch(html, /method="post"/);
  assert.doesNotMatch(html, /\/found\/bykhcd4wqnuv\/claim/);
  assert.match(html, /id="finder"/);
  assert.match(html, /id="manager"/);
  assert.match(html, /id="save-link"/);
  assert.match(html, /id="recovery-email" name="recoveryEmail" maxlength="254" required/);
  assert.match(html, /Demo only — no manager link was created/);
  assert.match(html, /name="linkSaved" required/);
  assert.match(html, /<input type="file" id="photo" name="photo" accept="image\/\*">/);
  assert.match(html, /<img class="photo" id="finder-photo" alt="" hidden>/);
  assert.match(html, /name="revealMode" value="lostonly" checked/);
  assert.doesNotMatch(html, /name="revealMode" value="always" checked/);
});

test('finder view carries its own amber palette and the lost banner uses the lost tokens', () => {
  const { html } = loadDemo();
  assert.match(html, /#finder\{[^}]*--accent:#f0b429/);
  assert.match(html, /#finder\{[^}]*--bg:#1a1512/);
  assert.match(html, /\.banner\{background:var\(--lost-bg\);border:2px solid var\(--lost\);color:var\(--lost-fg\)/);
  assert.match(html, /\.banner\{[^}]*text-align:center/);
  assert.match(html, /\.okmsg\{background:var\(--ok-bg\)/);
  assert.match(html, /--ok-bg:#16302c/);
  assert.match(html, /--lost:#ffb4a8;--lost-bg:#5c1a12;--lost-fg:#ffe6e1/);
});

test('pet-first demo can switch between item and pet fields', () => {
  const { kind, petOnly, node } = loadDemo();
  const needs = node('needs');
  assert.equal(kind.value, 'pet');
  assert.equal(node('switch-kind').textContent, 'Try an item tag instead');
  assert.equal(needs.required, true);
  assert.equal(petOnly.classList.contains('hidden'), false);

  node('switch-kind').handlers.click();
  assert.equal(kind.value, 'item');
  assert.equal(node('switch-kind').textContent, 'Try a pet tag instead');
  assert.equal(node('demo-title').textContent, 'Activate your V I Key® item tag');
  assert.equal(needs.required, false);
  assert.equal(petOnly.classList.contains('hidden'), true);

  node('switch-kind').handlers.click();
  assert.equal(kind.value, 'pet');
  assert.equal(node('demo-title').textContent, 'Activate your V I Key® pet tag');
  assert.equal(needs.required, true);
  assert.equal(petOnly.classList.contains('hidden'), false);
});

test('activation requires acknowledging the private manager link before entering finder view', () => {
  const { form, linkForm, shareButtons, location, node } = loadDemo();
  let prevented = false;

  form.elements.photo.files = [{ type: 'image/png' }];
  form.handlers.submit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(node('setup').hidden, true);
  assert.equal(node('verify-email').hidden, false);
  assert.equal(node('save-link').hidden, true);
  node('demo-confirm-email').handlers.click();
  assert.equal(node('verify-email').hidden, true);
  assert.equal(node('save-link').hidden, false);
  assert.equal(node('finder').hidden, true);
  assert.equal(node('manager').hidden, true);
  for (const button of shareButtons) button.handlers.click();
  assert.match(node('share-status').textContent, /no manager link was copied or sent/);
  linkForm.handlers.submit.call(linkForm, { preventDefault() {} });
  assert.equal(linkForm.elements.linkSaved.reported, true);
  assert.equal(node('save-link').hidden, false);
  linkForm.elements.linkSaved.checked = true;
  linkForm.handlers.submit.call(linkForm, { preventDefault() {} });
  assert.equal(node('save-link').hidden, true);
  assert.equal(node('finder').hidden, false);
  assert.equal(node('finder-name').textContent, 'Milo');
  assert.equal(node('finder-description').textContent, 'Tabby cat');
  assert.equal(node('finder-photo').src, 'data:image/png;base64,ZmFrZQ==');
  assert.equal(node('finder-photo').alt, 'Photo of Milo');
  assert.equal(node('contact-details').hidden, true);
  assert.equal(node('contact-unavailable').hidden, false);

  node('open-manager').handlers.click();
  assert.equal(node('manager').hidden, false);
  assert.equal(node('lost-preview').hidden, true);
  node('toggle-lost').handlers.click();
  assert.match(node('manager-status').textContent, /Lost mode is on/);
  assert.equal(node('toggle-lost').textContent, 'Mark as found');
  assert.equal(node('lost-preview').hidden, false);
  assert.equal(node('lost-preview').textContent, node('lost-banner').textContent);
  node('view-finder').handlers.click();
  assert.equal(node('lost-banner').hidden, false);
  assert.match(node('lost-banner').textContent, /reported LOST/);
  assert.equal(node('contact-owner').hidden, false);
  assert.equal(node('contact-details').hidden, true);
  node('contact-owner').handlers.click.call(node('contact-owner'));
  assert.equal(node('contact-details').hidden, false);
  assert.equal(node('contact-call').hidden, false);
  assert.equal(node('contact-sms').hidden, true);
  assert.doesNotMatch(node('contact-details').textContent, /07123456789/);
  node('include-location').checked = true;
  node('include-location').handlers.change.call(node('include-location'));
  assert.match(node('contact-status').textContent, /no location was requested/);
  node('contact-call').handlers.click();
  assert.match(node('contact-status').textContent, /no call or message was sent/);

  node('open-manager').handlers.click();
  node('toggle-lost').handlers.click();
  assert.equal(node('toggle-lost').textContent, 'Mark as lost');
  assert.equal(node('lost-preview').hidden, true);
  node('view-finder').handlers.click();
  assert.equal(node('lost-banner').hidden, true);
  assert.equal(node('contact-details').hidden, true);
  assert.equal(node('contact-owner').hidden, true);
  assert.equal(location.href, '/demo/');
});

test('recovery is simulated without sending email or changing a real link', () => {
  const { linkForm, node } = loadDemo();
  node('activate-tag').handlers.click();
  node('demo-confirm-email').handlers.click();
  linkForm.elements.linkSaved.checked = true;
  linkForm.handlers.submit.call(linkForm, { preventDefault() {} });
  node('open-recovery').handlers.click();
  assert.equal(node('recovery').hidden, false);
  node('demo-recover').handlers.click();
  assert.equal(node('recovery').hidden, true);
  assert.equal(node('save-link').hidden, false);
  assert.equal(linkForm.elements.linkSaved.checked, false);
});

test('manager recovery email is unobtrusive and its form only simulates sending', () => {
  const { html, node } = loadDemo();
  const manager = html.slice(html.indexOf('<section id="manager"'), html.indexOf('</section>', html.indexOf('<section id="manager"')));
  assert.ok(manager.indexOf('<h2>Lost mode</h2>') < manager.indexOf('<summary>Recovery email'));
  assert.match(manager, /<details class="card">\s*<summary>Recovery email <span class="small">\(verified\)/);
  let prevented = false;
  node('demo-recovery-email-form').handlers.submit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.match(node('demo-recovery-email-status').textContent, /no email was sent or saved/);
});

test('item lost preview matches the finder alert and contact remains available when always selected', () => {
  const { linkForm, revealMode, node } = loadDemo();
  node('switch-kind').handlers.click();
  revealMode.value = 'always';
  node('activate-tag').handlers.click();
  node('demo-confirm-email').handlers.click();
  linkForm.elements.linkSaved.checked = true;
  linkForm.handlers.submit.call(linkForm, { preventDefault() {} });
  node('open-manager').handlers.click();
  node('toggle-lost').handlers.click();
  assert.match(node('lost-preview').textContent, /This item has been reported LOST/);
  assert.equal(node('lost-preview').textContent, node('lost-banner').textContent);
  node('view-finder').handlers.click();
  assert.equal(node('lost-banner').hidden, false);
  node('open-manager').handlers.click();
  node('toggle-lost').handlers.click();
  node('view-finder').handlers.click();
  assert.equal(node('lost-banner').hidden, true);
  assert.equal(node('contact-owner').hidden, false);
  assert.equal(node('contact-details').hidden, true);
});

test('finder displays the sample photo when no upload is selected', () => {
  const { form, linkForm, node } = loadDemo();
  node('activate-tag').handlers.click();
  node('demo-confirm-email').handlers.click();
  linkForm.elements.linkSaved.checked = true;
  linkForm.handlers.submit.call(linkForm, { preventDefault() {} });
  assert.equal(node('finder-photo').src, 'https://pub-07ed0b0955a4401f9956c3ca7a33c40e.r2.dev/Demoonlylost.jpg');
  assert.equal(node('finder-photo').alt, 'Sample photo');
});

test('pet name choice follows activation, lost mode and manager changes', () => {
  const { form, linkForm, node } = loadDemo();
  form.elements.hideNameUntilLost.checked = true;
  form.elements.photo.files = [{ type: 'image/png' }];
  node('activate-tag').handlers.click();
  linkForm.elements.linkSaved.checked = true;
  linkForm.handlers.submit.call(linkForm, { preventDefault() {} });
  assert.equal(node('finder-name').textContent, 'Hello! I’m wearing a V I Key® lost and found tag.');
  assert.equal(node('finder-photo').alt, 'Photo of the pet');
  assert.equal(node('finder-learn').hidden, false);
  node('open-manager').handlers.click();
  assert.equal(node('manager-hide-name').checked, true);
  node('toggle-lost').handlers.click();
  node('view-finder').handlers.click();
  assert.equal(node('finder-name').textContent, 'Milo needs to get home');
  assert.equal(node('finder-photo').alt, 'Photo of Milo');
  assert.equal(node('finder-learn').hidden, true);
  node('open-manager').handlers.click();
  node('toggle-lost').handlers.click();
  node('view-finder').handlers.click();
  assert.equal(node('finder-name').textContent, 'Hello! I’m wearing a V I Key® lost and found tag.');
  assert.equal(node('finder-photo').alt, 'Photo of the pet');
  node('open-manager').handlers.click();
  const choice = node('manager-hide-name');
  choice.checked = false;
  choice.handlers.change.call(choice);
  node('view-finder').handlers.click();
  assert.equal(node('finder-name').textContent, 'Milo');
  assert.equal(node('finder-photo').alt, 'Photo of Milo');
});

test('lost heading falls back to the subject when no name is set', () => {
  const { form, linkForm, node } = loadDemo();
  form.elements.name.value = '';
  node('activate-tag').handlers.click();
  node('demo-confirm-email').handlers.click();
  linkForm.elements.linkSaved.checked = true;
  linkForm.handlers.submit.call(linkForm, { preventDefault() {} });
  node('open-manager').handlers.click();
  node('toggle-lost').handlers.click();
  node('view-finder').handlers.click();
  assert.equal(node('finder-name').textContent, 'This pet needs to get home');
});

test('name hiding applies only to pets', () => {
  const { form, linkForm, node } = loadDemo();
  node('switch-kind').handlers.click();
  form.elements.hideNameUntilLost.checked = true;
  node('activate-tag').handlers.click();
  linkForm.elements.linkSaved.checked = true;
  linkForm.handlers.submit.call(linkForm, { preventDefault() {} });
  assert.equal(node('finder-name').textContent, 'Milo');
  assert.equal(node('finder-learn').hidden, true);
  assert.equal(node('manager-name-setting').hidden, true);
});
