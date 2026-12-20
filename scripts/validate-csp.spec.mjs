import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { CSP_NONCE_PLACEHOLDER, validateCsp } from './validate-csp.mjs';

let browserDirectory;
const nonce = `nonce="${CSP_NONCE_PLACEHOLDER}"`;
const root = `<app-root ngCspNonce="${CSP_NONCE_PLACEHOLDER}"></app-root>`;
const shell = `<!doctype html><html><head><base href="/"></head><body>${root}</body></html>`;

beforeEach(async () => {
  browserDirectory = await mkdtemp(join(tmpdir(), 'snap-copy-web-csp-'));
  await writeFile(join(browserDirectory, 'index.html'), shell);
  await writeFile(join(browserDirectory, 'index.csr.html'), shell);
  await mkdir(join(browserDirectory, 'privacy-policy'));
  await writeFile(join(browserDirectory, 'privacy-policy/index.html'), shell);
});

afterEach(async () => {
  assert.equal(dirname(resolve(browserDirectory)), resolve(tmpdir()));
  assert.ok(basename(browserDirectory).startsWith('snap-copy-web-csp-'));
  await rm(browserDirectory, { recursive: true, force: true });
});

async function snapshot() {
  const entries = await readdir(browserDirectory, { recursive: true, withFileTypes: true });
  const filenames = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  return Promise.all(filenames.map(async (filename) => [filename, await readFile(filename)]));
}

test('validates all entrypoints without executing scripts, rewriting bytes, or creating assets', async () => {
  const html = `<!DOCTYPE html>\r\n<html><head><base href="/"></head><body><!--nghm-->
<script ${nonce} id="ng-event-dispatch-contract">throw new Error('Must not execute');</script>
<script ${nonce}>window.message = "Hello, 世界";</script>
<app-root ngCspNonce="${CSP_NONCE_PLACEHOLDER}" ngh="0"><!--container--></app-root>
<script id="ng-state" type="application/json">{"value":"<script>"}</script>
<script type="application/ld+json">{"@type":"WebApplication"}</script>
<script src="main.js" type="module"></script></body></html>\r\n`;
  const csrHtml = shell.replace('</body>', `<script ${nonce}>window.csr = true;</script></body>`);
  await writeFile(join(browserDirectory, 'index.html'), html);
  await writeFile(join(browserDirectory, 'index.csr.html'), csrHtml);
  const before = await snapshot();

  assert.deepEqual(await validateCsp(browserDirectory), {
    entryPointCount: 3,
    inlineScriptCount: 3,
  });
  await validateCsp(browserDirectory);
  assert.deepEqual(await snapshot(), before);
});

test('accepts classic scripts, modules, and scripts inside nested templates', async () => {
  const html = shell.replace(
    '</body>',
    `
<script ${nonce} type="application/javascript">window.classic = true;</script>
<script ${nonce} type="module">export const value = 1;</script>
<script ${nonce} type=" TeXt/JaVaScRiPt ">window.legacy = true;</script>
<script ${nonce} async defer>window.inlineTiming = true;</script>
<template><template><script ${nonce}>window.template = true;</script></template></template>
</body>`,
  );
  await writeFile(join(browserDirectory, 'index.html'), html);

  assert.equal((await validateCsp(browserDirectory)).inlineScriptCount, 5);
});

test('accepts nonce placeholders on styles, links, external scripts, and data blocks', async () => {
  const html = shell.replace(
    '</head>',
    `
<style ${nonce}>body { color: white; }</style>
<link ${nonce} rel="stylesheet" href="styles.css">
<script ${nonce} src="main.js" type="module"></script>
<script ${nonce} type="application/json">{"data":true}</script></head>`,
  );
  await writeFile(join(browserDirectory, 'index.html'), html);

  assert.equal((await validateCsp(browserDirectory)).inlineScriptCount, 0);
});

test('keeps the source HTML and documented CSP placeholder in sync', async () => {
  const source = await readFile(new URL('../src/index.html', import.meta.url), 'utf8');
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const attribute = `ngCspNonce="${CSP_NONCE_PLACEHOLDER}"`;

  assert.ok(source.includes(attribute));
  assert.ok(readme.includes(attribute));
});

for (const filename of ['index.html', 'index.csr.html', 'privacy-policy/index.html']) {
  test(`fails without modifying output when ${filename} is missing`, async () => {
    await rm(join(browserDirectory, filename));
    const before = await snapshot();

    await assert.rejects(validateCsp(browserDirectory), { code: 'ENOENT' });

    assert.deepEqual(await snapshot(), before);
  });

  for (const [description, html, error] of [
    ['missing root', shell.replace(root, ''), /expected one app-root/],
    ['duplicate roots', shell.replace(root, root + root), /expected one app-root/],
    ['missing root nonce', shell.replace(root, '<app-root></app-root>'), /ngCspNonce/],
    ['fixed root nonce', shell.replace(CSP_NONCE_PLACEHOLDER, 'fixed-nonce'), /ngCspNonce/],
    ['empty root nonce', shell.replace(CSP_NONCE_PLACEHOLDER, ''), /ngCspNonce/],
    [
      'missing script nonce',
      shell.replace('</body>', '<script>window.value = 1;</script></body>'),
      /inline script must have nonce/,
    ],
    [
      'unclosed scripts',
      shell + `<script ${nonce}>window.value = 1;`,
      /missing its opening or closing tag/,
    ],
  ]) {
    test(`rejects ${description} in ${filename}`, async () => {
      await writeFile(join(browserDirectory, filename), html);
      const before = await snapshot();

      await assert.rejects(validateCsp(browserDirectory), error);

      assert.deepEqual(await snapshot(), before);
    });
  }
}

for (const [description, markup, error] of [
  ['missing script nonce', '<script>window.value = 1;</script>', /inline script must have nonce/],
  ['empty script nonce', '<script nonce="">window.value = 1;</script>', /nonce on script must use/],
  [
    'fixed script nonce',
    '<script nonce="fixed">window.value = 1;</script>',
    /nonce on script must use/,
  ],
  [
    'missing module nonce',
    '<script type="module">export const value = 1;</script>',
    /inline script must have nonce/,
  ],
  ['empty script without nonce', '<script></script>', /inline script must have nonce/],
  [
    'nested script without nonce',
    '<template><template><script>window.value = 1;</script></template></template>',
    /inline script must have nonce/,
  ],
  ['event handlers', '<link onload="this.media=\'all\'">', /inline event handler onload/],
  [
    'handlers inside templates',
    '<template><button ONCLICK="alert(1)"></button></template>',
    /onclick/,
  ],
  ['JavaScript URLs', '<a href="javascript:alert(1)">Link</a>', /javascript: URL/],
  [
    'encoded JavaScript URLs',
    '<a href="&#32;java&#9;script&#58;alert(1)">Link</a>',
    /javascript: URL/,
  ],
  ['import maps', `<script ${nonce} type="importmap">{"imports":{}}</script>`, /importmap scripts/],
  [
    'speculation rules',
    `<script ${nonce} type="speculationrules">{}</script>`,
    /speculationrules scripts/,
  ],
  [
    'SVG scripts',
    `<svg><script ${nonce}>window.value = 1;</script></svg>`,
    /only HTML inline scripts/,
  ],
  [
    'inline integrity',
    `<script ${nonce} integrity="sha256-old">window.value = 1;</script>`,
    /integrity/,
  ],
  [
    'fixed style nonce',
    '<style nonce="fixed">body { color: white; }</style>',
    /nonce on style must use/,
  ],
  [
    'fixed external script nonce',
    '<script nonce="fixed" src="main.js"></script>',
    /nonce on script must use/,
  ],
]) {
  test(`rejects ${description} without changing any entrypoint`, async () => {
    await writeFile(
      join(browserDirectory, 'index.csr.html'),
      shell.replace('</body>', markup + '</body>'),
    );
    const before = await snapshot();

    await assert.rejects(validateCsp(browserDirectory), error);

    assert.deepEqual(await snapshot(), before);
  });
}
