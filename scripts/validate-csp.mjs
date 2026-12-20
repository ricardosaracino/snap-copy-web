import { JSDOM } from 'jsdom';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Nginx replaces this marker with the same per-response nonce used in its CSP header.
export const CSP_NONCE_PLACEHOLDER = '__SNAP_COPY_CSP_NONCE__';

const htmlFiles = ['index.html', 'index.csr.html', 'privacy-policy/index.html'];

const javascriptTypes = new Set([
  '',
  'module',
  'application/ecmascript',
  'application/javascript',
  'application/x-ecmascript',
  'application/x-javascript',
  'text/ecmascript',
  'text/javascript',
  'text/javascript1.0',
  'text/javascript1.1',
  'text/javascript1.2',
  'text/javascript1.3',
  'text/javascript1.4',
  'text/javascript1.5',
  'text/jscript',
  'text/livescript',
  'text/x-ecmascript',
  'text/x-javascript',
]);

function* elementsIn(root) {

  for (const element of root.querySelectorAll('*')) {
    yield element;

    if (element.localName === 'template' && element.content) {
      yield* elementsIn(element.content);
    }
  }
}

function validateHtml(html, filename) {

  // Parse only for validation. Serializing or rewriting the HTML can alter hydration markup.
  const dom = new JSDOM(html, { includeNodeLocations: true });

  let inlineScriptCount = 0;

  try {

    const roots = dom.window.document.body.querySelectorAll('app-root');

    if (roots.length !== 1 || roots[0].getAttribute('ngCspNonce') !== CSP_NONCE_PLACEHOLDER) {
      throw new Error(
        `${filename}: expected one app-root with ngCspNonce="${CSP_NONCE_PLACEHOLDER}".`,
      );
    }

    for (const element of elementsIn(dom.window.document)) {
      for (const attribute of element.attributes) {
        if (/^on/i.test(attribute.name)) {
          throw new Error(
            `${filename}: inline event handler ${attribute.name} is not CSP-compatible.`,
          );
        }

        // HTML parsing decodes entities; URL parsing also removes embedded tabs and newlines.
        if (/^[\u0000-\u0020]*javascript:/i.test(attribute.value.replace(/[\t\n\r]/g, ''))) {
          throw new Error(
            `${filename}: javascript: URL in ${attribute.name} is not CSP-compatible.`,
          );
        }

        if (
          /^(nonce|ngcspnonce)$/i.test(attribute.name) &&
          attribute.value !== CSP_NONCE_PLACEHOLDER
        ) {
          throw new Error(
            `${filename}: ${attribute.name} on ${element.localName} must use ${CSP_NONCE_PLACEHOLDER}.`,
          );
        }
      }

      if (element.localName !== 'script') {
        continue;
      }

      const type = (element.getAttribute('type') ?? '').trim().toLowerCase();

      if (type === 'importmap' || type === 'speculationrules') {
        throw new Error(`${filename}: ${type} scripts require a separate CSP strategy.`);
      }

      if (!javascriptTypes.has(type) || element.hasAttribute('src')) {
        continue;
      }

      if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
        throw new Error(`${filename}: only HTML inline scripts are supported.`);
      }

      if (element.getAttribute('nonce') !== CSP_NONCE_PLACEHOLDER) {
        throw new Error(
          `${filename}: executable inline script must have nonce="${CSP_NONCE_PLACEHOLDER}".`,
        );
      }

      const location = dom.nodeLocation(element);

      if (!location?.startTag || !location.endTag) {
        throw new Error(`${filename}: an inline script is missing its opening or closing tag.`);
      }

      if (element.hasAttribute('integrity')) {
        throw new Error(`${filename}: an inline script has an integrity attribute.`);
      }

      inlineScriptCount++;
    }

  } finally {

    dom.window.close();
  }

  return inlineScriptCount;
}

export async function validateCsp(browserDirectory) {

  const inputs = await Promise.all(
    htmlFiles.map(async (filename) => ({
      filename,
      html: await readFile(join(browserDirectory, filename), 'utf8'),
    })),
  );

  const counts = inputs.map(({ filename, html }) => validateHtml(html, filename));

  return {
    entryPointCount: inputs.length,
    inlineScriptCount: counts.reduce((total, count) => total + count, 0),
  };
}

if (import.meta.main) {
  const browserDirectory = fileURLToPath(
    new URL('../dist/snap-copy-web/browser/', import.meta.url),
  );

  const { entryPointCount, inlineScriptCount } = await validateCsp(browserDirectory);

  console.log(
    `CSP: validated ${entryPointCount} HTML entrypoints and ${inlineScriptCount} inline scripts with nonce placeholders.`,
  );
}
