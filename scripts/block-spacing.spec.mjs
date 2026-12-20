import { ESLint } from 'eslint';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { format, getFileInfo, resolveConfig } from 'prettier';
import stylelint from 'stylelint';

const ruleId = 'prettier/prettier';
const eslint = new ESLint();
const fixer = new ESLint({ fix: (message) => message.ruleId === ruleId });

async function formattingOptions(filePath) {
  return { ...(await resolveConfig(filePath, { editorconfig: true })), filepath: resolve(filePath) };
}

async function checkFormatting(filePath, expected, input = expected.replaceAll('\n\n', '\n')) {
  const options = await formattingOptions(filePath);

  const [report] = await eslint.lintText(input, { filePath });
  assert.ok(report.messages.some((message) => message.ruleId === ruleId));

  const [fixed] = await fixer.lintText(input, { filePath });
  assert.equal(fixed.output, expected);
  assert.equal(await format(input, options), expected);
  assert.equal(await format(expected, options), expected);

  const [clean] = await eslint.lintText(expected, { filePath });
  assert.deepEqual(clean.messages, []);
}

test('removes blank lines between imports without changing their order or dynamic imports', async () => {
  const lint = new ESLint({ fix: true });
  const input = "import './second';\n\nimport './first';\n\nimport('./lazy');\n";
  for (const filePath of ['src/app/example.ts', 'src/app/example.spec.ts', 'scripts/example.mjs']) {
    const [fixed] = await lint.lintText(input, { filePath });
    assert.equal(fixed.output, "import './second';\nimport './first';\n\nimport('./lazy');\n");
    assert.deepEqual(fixed.messages, []);
  }

  const [script] = await lint.lintText(
    "const a = require('a');\n\nconst b = require('b');\n\nmodule.exports = { a, b };\n",
    { filePath: 'scripts/example.cjs' },
  );
  assert.equal(
    script.output,
    "const a = require('a');\nconst b = require('b');\n\nmodule.exports = { a, b };\n",
  );
  assert.deepEqual(script.messages, []);
});

test('keeps module and component metadata fields and list entries together', async () => {
  for (const decorator of ['Component', 'NgModule', 'Module']) {
    const expected = `@${decorator}({
  imports: [
    SharedModule,
    UploadModule.configure({
      enabled: true,
    }),
  ],
  providers: [UploadService],
  exports: [UploadModule],
})
export class Example {}
`;
    await checkFormatting('src/app/example.ts', expected, expected.replaceAll(',\n', ',\n\n'));
  }
});

test('compacts application providers while preserving comments and unrelated arrays', async () => {
  const expected = `export const config: ApplicationConfig = {
  providers: [
    provideClientHydration(), // Hydrate first.
    provideRouter(routes),
  ],
};

export const groups = [
  {
    name: 'one',
  },

  {
    name: 'two',
  },
];
`;
  await checkFormatting('src/app/app.config.ts', expected, expected.replace('first.\n', 'first.\n\n'));
});

test('keeps stylesheet imports together and preserves spacing around the group', async () => {
  const code = "@layer base;\n\n@import 'a.css';\n\n@import 'b.css';\n\n@layer utilities;\n";
  const result = await stylelint.lint({ code, codeFilename: 'src/example.css', fix: true });
  assert.equal(result.code, "@layer base;\n\n@import 'a.css';\n@import 'b.css';\n\n@layer utilities;\n");
  assert.equal(result.errored, false);
});

test('separates members, callbacks, guards and returns while keeping related declarations together', async () => {
  await checkFormatting(
    'src/app/example.ts',
    `import { Component } from '@angular/core';
import { values } from './values';

@Component({ selector: 'app-example', template: '' })
export class Example {

  readonly items = values;

  /** Sum positive values. */
  sum() {

    let total = 0;
    let count = 0;

    const update = (value: number) => {

      if (value <= 0) {
        return;
      }

      total += value;

      count++;
    };

    this.items.forEach(update);

    return { total, count };
  }
}
`,
  );
});

test('keeps comments attached and pads try, catch and finally blocks in scripts', async () => {
  await checkFormatting(
    'scripts/example.mjs',
    `export function load(input) {

  // Read the original value.
  const text = input.read(); // Keep this inline.

  try {

    return JSON.parse(text);

  } catch {

    return null;

  } finally {

    input.close();
  }
}
`,
  );
});

test('uses EditorConfig indentation, line endings and TypeScript style in both tools', async () => {
  const file = 'src/app/example.ts';
  const options = await formattingOptions(file);
  assert.equal(options.tabWidth, 2);
  assert.equal(options.useTabs, false);
  assert.equal(options.endOfLine, 'lf');

  await checkFormatting(
    file,
    `import { run } from 'a';
import { alpha, beta, last } from 'z';
import './second';
import './first';

export function example() {

  if (alpha) {
    return run('yes');
  } else {
    return { beta, last };
  }
}
`,
    [
      'import {last,alpha} from "z"',
      'import {run} from "a"',
      'import {beta} from "z"',
      'import "./second"',
      'import "./first"',
      'export function example() {',
      '\tif(alpha) return run("yes"); else return {beta,last}',
      '}',
    ].join('\r\n'),
  );
});

test('adds braces to loops', async () => {
  await checkFormatting(
    'src/app/example.ts',
    `export function count(values: number[]) {

  let sum = 0;

  for (const value of values) {
    sum += value;
  }

  while (sum > 10) {
    sum--;
  }

  do {
    sum++;
  } while (sum < 1);

  return sum;
}
`,
    'export function count(values: number[]) { let sum = 0; for (const value of values) sum += value; while (sum > 10) sum--; do sum++; while (sum < 1); return sum; }',
  );
});

test('preserves HTML spacing while fixing unquoted attributes', async () => {
  const filePath = 'src/app/example.html';
  const input = '<section>\n\n    <input  disabled title = Example [(value)]=item/>\n\n</section>';
  const info = await getFileInfo(filePath, { ignorePath: '.prettierignore' });
  assert.equal(info.ignored, true);

  const [fixed] = await new ESLint({ fix: true }).lintText(input, { filePath });
  assert.equal(fixed.output, input.replace('Example', '"Example"').replace('=item', '="item"'));
  assert.deepEqual(fixed.messages, []);
});

test('keeps template checks active without formatting external or inline HTML', async () => {
  const template = '<div>\n\n   <img  src="logo.png"/>\n\n</div>';
  const component = `import { Component } from '@angular/core';

@Component({
  selector: 'app-example',
  template: \`${template}\`,
})
export class Example {}
`;
  for (const [filePath, input] of [
    ['src/app/example.html', template],
    ['src/app/example.ts', component],
  ]) {
    const [report] = await eslint.lintText(input, { filePath });
    assert.deepEqual(report.messages.map((message) => message.ruleId), [
      '@angular-eslint/template/alt-text',
    ]);
  }
  const options = await formattingOptions('src/app/example.ts');
  assert.equal(await format(component, options), component);

  const withStyles = component.replace('})', '  styles: `p{color:red}`,\n})');
  const formatted = await format(withStyles, options);
  assert.ok(formatted.includes(template));
  assert.ok(formatted.includes('color: red;'));
});

test('leaves test files on the normal ESLint and Prettier settings', async () => {
  const input = 'export function example() {\n  return 1;\n}\n';
  for (const file of ['src/app/example.spec.ts', 'src/app/example.test.ts', 'scripts/example.spec.mjs']) {
    const config = await eslint.calculateConfigForFile(file);
    assert.equal(config?.rules?.[ruleId], undefined);
    const options = await formattingOptions(file);
    assert.equal(await format(input, options), input);
  }
});
