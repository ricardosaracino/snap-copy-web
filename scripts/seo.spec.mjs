import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

test('omits canonical URLs and sets noindex on the transfer shell before Angular starts', async () => {
  const { window } = await JSDOM.fromFile('src/index.html');
  const head = window.document.head;
  const robots = head.querySelectorAll('meta[name="robots"]');

  assert.equal(robots.length, 1);
  assert.equal(robots[0].content, 'noindex, nofollow');
  assert.equal(head.querySelector('link[rel~="canonical"], meta[property="og:url"]'), null);
});

test('uses one social preview for Open Graph, Twitter and structured data', async () => {
  const { window } = await JSDOM.fromFile('src/index.html');
  const head = window.document.head;
  const preview = 'https://snapcopy.cc/social-preview.jpg';
  const metadata = JSON.parse(head.querySelector('script[type="application/ld+json"]').textContent);
  const values = (selector) => Array.from(head.querySelectorAll(selector), (tag) => tag.content);

  assert.deepEqual(values('meta[property="og:image"]'), [preview]);
  assert.deepEqual(values('meta[name="twitter:image"]'), [preview]);
  assert.equal(metadata.image, preview);
  assert.deepEqual(values('meta[property="og:image:type"]'), ['image/jpeg']);
  assert.deepEqual(values('meta[property="og:image:width"]'), ['1200']);
  assert.deepEqual(values('meta[property="og:image:height"]'), ['630']);
  const alt = head.querySelector('meta[property="og:image:alt"]').content;
  assert.ok(alt.trim());
  assert.deepEqual(values('meta[name="twitter:image:alt"]'), [alt]);
});

test('advertises only canonical HTTPS pages in the sitemap', async () => {
  const robots = await readFile('public/robots.txt', 'utf8');
  const { window } = await JSDOM.fromFile('public/sitemap.xml');
  const urls = window.document.querySelectorAll('urlset > url > loc');

  assert.match(robots, /^Sitemap: https:\/\/snapcopy\.cc\/sitemap\.xml$/m);
  assert.deepEqual(Array.from(urls, (url) => url.textContent).sort(), [
    'https://snapcopy.cc/',
    'https://snapcopy.cc/privacy-policy',
  ]);
});
