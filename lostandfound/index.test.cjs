const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, statSync } = require('node:fs');

test('landing page presents the pet tag journey and retains working actions', () => {
  const html = readFileSync(`${__dirname}/index.html`, 'utf8');
  const headings = [...html.matchAll(/<h[12]>(.*?)<\/h[12]>/g)].map(match => match[1]);
  assert.deepEqual(headings, [
    'Lost &amp; Found',
    'How It Works',
    'Why Pet Owners Choose V I Key®',
    "You're in control",
    'Try the demo',
    'Get your tag'
  ]);
  assert.match(html, /<meta name="description" content="[^"]*zero monthly subscriptions/);
  assert.match(html, /Pay once • Zero monthly subscriptions/);
  assert.match(html, /<a class="button" href="#get-your-tag">Get Your Tag<\/a>/);
  assert.match(html, /<section class="card" id="get-your-tag">\s*<h2>Get your tag<\/h2>/);
  assert.match(html, /href="\/demo\/">Open the demo<\/a>/);
  assert.match(html, /href="mailto:vikeyshop@outlook\.com\?subject=Lost%20%26%20Found%20tag%20enquiry">Email us<\/a>/);
  assert.match(html, /<details>\s*<summary>Phone Compatibility<\/summary>/);
  assert.match(html, /<img class="finish-banner" src="\/lostandfound\/banner\.webp"[^>]+alt="[^"]+"[^>]+loading="lazy">/);
  assert.ok(statSync(`${__dirname}/banner.webp`).size > 0);
  assert.ok(html.indexOf('class="finish-banner"') > html.indexOf('<h2>Get your tag</h2>'));
  assert.ok(html.indexOf('class="finish-banner"') < html.indexOf("A tag can help a finder contact you"));
  assert.match(html, /A tag can help a finder contact you, but it doesn't track a pet or item\./);
});
