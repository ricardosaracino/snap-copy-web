import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { parseEnv } from 'node:util';

let fixtureRoot;

beforeEach(async () => {
  fixtureRoot = await mkdtemp(join(tmpdir(), 'snap-copy-web-env-'));
  await mkdir(join(fixtureRoot, 'scripts'));
  await copyFile(
    new URL('./ng-with-env.mjs', import.meta.url),
    join(fixtureRoot, 'scripts', 'ng.mjs'),
  );
  const cliDirectory = join(fixtureRoot, 'node_modules', '@angular', 'cli', 'bin');
  await mkdir(cliDirectory, { recursive: true });
  await writeFile(
    join(cliDirectory, 'ng.js'),
    `process.stdout.write(JSON.stringify(process.argv.slice(2)));
if (process.argv.includes('--fail')) {
  process.exitCode = 17;
}
`,
  );
});

afterEach(async () => {
  assert.equal(dirname(resolve(fixtureRoot)), resolve(tmpdir()));
  assert.ok(basename(fixtureRoot).startsWith('snap-copy-web-env-'));
  await rm(fixtureRoot, { recursive: true, force: true });
});

function runCli(args = ['build'], apiBaseUrl) {
  const env = { ...process.env };
  delete env.API_BASE_URL;
  if (apiBaseUrl !== undefined) {
    env.API_BASE_URL = apiBaseUrl;
  }

  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [join(fixtureRoot, 'scripts', 'ng.mjs'), ...args], {
    cwd: fixtureRoot,
    env,
    encoding: 'utf8',
  });
  return { ...result, startedAt, finishedAt: Date.now() };
}

function cliArguments(result) {
  assert.equal(result.status, 0, result.stderr);
  const args = JSON.parse(result.stdout);
  const timestampPrefix = '__SNAP_COPY_BUILD_TIMESTAMP__=';
  const timestamps = args.filter((argument) => argument.startsWith(timestampPrefix));
  assert.equal(timestamps.length, 1);
  const timestamp = JSON.parse(timestamps[0].slice(timestampPrefix.length));
  const buildTime = Date.parse(timestamp);
  assert.equal(new Date(buildTime).toISOString(), timestamp);
  assert.ok(buildTime >= result.startedAt && buildTime <= result.finishedAt);
  const timestampIndex = args.indexOf(timestamps[0]);
  assert.equal(args[timestampIndex - 1], '--define');
  args.splice(timestampIndex - 1, 2);
  return args;
}

test('uses /api/v2 when neither .env nor a shell variable supplies a URL', () => {
  assert.deepEqual(cliArguments(runCli()), [
    'build',
    '--define',
    '__SNAP_COPY_API_BASE_URL__="/api/v2"',
  ]);
});

test('keeps the Angular default, environment example and development proxy on /api/v2', async () => {
  const read = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
  const { projects } = JSON.parse(await read('angular.json'));
  const { build, serve } = projects['snap-copy-web'].architect;
  const base = JSON.parse(build.options.define.__SNAP_COPY_API_BASE_URL__);
  assert.equal(base, '/api/v2');
  assert.equal(parseEnv(await read('.env.example')).API_BASE_URL, base);

  const proxy = JSON.parse(await read(serve.options.proxyConfig));
  const rule = proxy[base + '/**'];
  assert.equal(rule.target, 'http://localhost:3000');
  assert.equal(rule.ws, true);
  const [[pattern, replacement]] = Object.entries(rule.pathRewrite);
  const rewrite = (path) => path.replace(new RegExp(pattern), replacement);
  for (const path of ['/transfer/id', '/secure/upload/id', '/mail', '/events', '/event-tickets']) {
    assert.equal(rewrite(base + path), path);
  }
  for (const path of ['/api/v20/upload/id', '/download/id', '/secure/download/id']) {
    assert.equal(rewrite(path), path);
  }
});

test('loads the URL from .env and only defines the API URL and build timestamp', async () => {
  await writeFile(
    join(fixtureRoot, '.env'),
    'API_BASE_URL="https://api.example.test/files"\nUNRELATED_VALUE=not-for-the-browser\n',
  );

  assert.deepEqual(cliArguments(runCli()), [
    'build',
    '--define',
    '__SNAP_COPY_API_BASE_URL__="https://api.example.test/files"',
  ]);
});

test('gives the shell variable precedence over .env', async () => {
  await writeFile(join(fixtureRoot, '.env'), 'API_BASE_URL=/from-file\n');

  assert.deepEqual(cliArguments(runCli(['build'], '/from-shell')), [
    'build',
    '--define',
    '__SNAP_COPY_API_BASE_URL__="/from-shell"',
  ]);
});

test('preserves an explicitly empty shell value for same-origin root endpoints', async () => {
  await writeFile(join(fixtureRoot, '.env'), 'API_BASE_URL=/from-file\n');

  assert.deepEqual(cliArguments(runCli(['build'], '')), [
    'build',
    '--define',
    '__SNAP_COPY_API_BASE_URL__=""',
  ]);
});

test('forwards serve arguments without shell expansion and quotes the define value', () => {
  const apiBaseUrl = 'https://api.example.test/北/with spaces/"quotes"/$VALUE';
  const args = cliArguments(runCli(['serve', '--port', '4300'], apiBaseUrl));

  assert.deepEqual(args.slice(0, 4), ['serve', '--port', '4300', '--define']);
  assert.equal(args.length, 5);
  assert.equal(JSON.parse(args[4].slice('__SNAP_COPY_API_BASE_URL__='.length)), apiBaseUrl);
});

test('forwards watch and development configuration arguments', () => {
  assert.deepEqual(cliArguments(runCli(['build', '--watch', '--configuration', 'development'])), [
    'build',
    '--watch',
    '--configuration',
    'development',
    '--define',
    '__SNAP_COPY_API_BASE_URL__="/api/v2"',
  ]);
});

test('preserves a failing CLI exit code', () => {
  assert.equal(runCli(['build', '--fail']).status, 17);
});
