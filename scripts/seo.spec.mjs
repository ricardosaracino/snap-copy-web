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
