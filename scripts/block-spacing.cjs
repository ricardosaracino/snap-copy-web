const { doc, util } = require('prettier');
// Compose with the brace printer so both rules use the same syntax tree.
const { printers } = require('prettier-plugin-curly');

const bodyTypes = ['Program', 'BlockStatement', 'ClassBody', 'TSInterfaceBody'];

const functionTypes = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

function isImport(node) {

  return (
    node.type === 'ImportDeclaration' ||
    (node.type === 'VariableDeclaration' && node.declarations[0].init?.callee?.name === 'require')
  );
}

function receiver(statement, text) {

  const { callee, left } = statement.expression;

  const object = callee?.object ?? left?.object;

  return object && text.slice(...object.range);
}

function canGroup(previous, current, inControlFlow, text) {

  if (isImport(previous) && isImport(current)) {
    return true;
  }

  if (previous.type !== current.type) {
    return false;
  }

  if (current.type === 'TSPropertySignature') {
    return true;
  }

  if (current.type === 'VariableDeclaration') {
    return previous.kind === 'let' && current.kind === 'let';
  }

  if (current.type === 'ExpressionStatement') {
    const target = receiver(previous, text);

    return inControlFlow || (target && target === receiver(current, text));
  }

  return false;
}

function metadataEntries(path) {

  const { node, parent, grandparent } = path;

  const isList = node.type === 'ArrayExpression' && parent?.type === 'Property';

  const object = isList ? grandparent : node;

  if (object?.type !== 'ObjectExpression') {
    return;
  }

  // A list sits two levels below its metadata object, through a property.
  const owner = isList ? path.getParentNode(3) : grandparent;

  // Standalone application and route providers also appear outside decorators.
  if (
    owner?.type === 'Decorator' ||
    object.properties.some(({ key }) => ['imports', 'providers'].includes(key?.name ?? key?.value))
  ) {
    return isList ? node.elements.filter(Boolean) : object.properties;
  }
}

function compactEntries(entries, options) {

  // Mask blank lines only between siblings. Keep source offsets and child content intact.
  let { originalText } = options;

  for (let index = 1; index < entries.length; index++) {
    const start = options.locEnd(entries[index - 1]);

    const end = options.locStart(entries[index]);

    const gap = originalText.slice(start, end);

    const compact = gap.replace(/\n(?=[ \t]*\n)/g, ' ');

    if (compact !== gap) {
      originalText = originalText.slice(0, start) + compact + originalText.slice(end);
    }
  }

  return originalText === options.originalText ? options : { ...options, originalText };
}

/** @type {import('prettier').Printer} */
const printer = {
  ...printers.estree,
  embed(path, options) {

    // Preserve inline Angular templates while still formatting embedded styles.
    const key = path.parent?.key;

    if (path.node.type === 'TemplateLiteral' && (key?.name ?? key?.value) === 'template') {
      return;
    }

    return printers.estree.embed(path, options);
  },

  print(path, options, print, args) {

    const { node, parent, grandparent } = path;

    const entries = metadataEntries(path);

    if (entries?.length) {
      return printers.estree.print(path, compactEntries(entries, options), print, args);
    }

    if (!bodyTypes.includes(node.type) || !node.body.length) {
      return printers.estree.print(path, options, print, args);
    }

    const inFunction = functionTypes.has(parent?.type);

    const inControlFlow = node.type === 'BlockStatement' && !inFunction;

    const padStart =
      node.type === 'ClassBody' ||
      inFunction ||
      parent?.type === 'TryStatement' ||
      parent?.type === 'CatchClause';

    const padEnd =
      parent?.block === node || (parent?.type === 'CatchClause' && grandparent?.finalizer);

    // Print the entire child, including its comments, before adding our blank lines.
    function printChild(...args) {

      const child = print(...args);

      if (path.siblings !== node.body) {
        return child;
      }

      const before = path.isFirst
        ? padStart
        : !canGroup(path.previous, path.node, inControlFlow, options.originalText) &&
          !util.isNextLineEmpty(options.originalText, options.locEnd(path.previous));

      const after = path.isLast && padEnd;

      return before || after
        ? [before ? doc.builders.hardline : '', child, after ? doc.builders.hardline : '']
        : child;
    }

    return printers.estree.print(path, options, printChild, args);
  },
};

module.exports = { printers: { estree: printer } };
