import { Parser } from 'acorn';
import { use } from './optional.js';

function callee(node) {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'MemberExpression' && !node.computed)
    return callee(node.object) + '.' + node.property.name;
}

// Observe finished expressions during parsing. This avoids allocating a
// second token stream and traversing the whole JS syntax tree afterwards.
class JavaScript extends Parser {
  next(ignoreEscape) {
    if (this.print && this.end > this.start) this.spans.push(this.start, this.end);
    super.next(ignoreEscape);
  }
  finishNode(node, type) {
    const result = super.finishNode(node, type);
    collect(result, this);
    return result;
  }
  finishNodeAt(node, type, pos, loc) {
    const result = super.finishNodeAt(node, type, pos, loc);
    collect(result, this);
    return result;
  }
}

function collect(node, output) {
  switch (node.type) {
    case 'CallExpression':
    case 'NewExpression':
      if (output.print) return;
      output.calls.push({
        name: callee(node.callee),
        offset: node.start,
        args: node.arguments,
        construct: node.type === 'NewExpression',
      });
      break;
    case 'ImportExpression':
      // The TS plugin represents import options as the first extra argument.
      output.imports.push({ ...node, options: node.options ?? node.arguments?.[0] });
      break;
    case 'ImportDeclaration':
    case 'ExportAllDeclaration':
    case 'ExportNamedDeclaration':
      if (node.source) output.imports.push(node);
      break;
    case 'BinaryExpression':
      // Do not remove parentheses that separate a keyword from a number.
      if (
        output.print &&
        node.left.start === node.start &&
        node.right.end === node.end &&
        node.left.type === 'Literal' &&
        node.right.type === 'Literal' &&
        typeof node.left.value === 'number' &&
        typeof node.right.value === 'number'
      ) {
        const a = node.left.value,
          b = node.right.value;
        const value = { '+': a + b, '-': a - b, '*': a * b, '/': a / b, '%': a % b }[node.operator];
        if (Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0))
          output.folds.push({ start: node.start, end: node.end, text: String(value) });
      }
      break;
  }
}

// TypeScript may backtrack while disambiguating type arguments. Only its
// committed AST can supply reliable import and permission locations.
function visit(node, output) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) visit(child, output);
  } else if (node.type) {
    collect(node, output);
    for (const key of Object.keys(node)) if (key !== 'loc') visit(node[key], output);
  }
}

// Only a complete top-level declaration with one stable binding can be
// replaced in isolation. Reject ASI boundaries, destructuring, re-exports
// and statements that could consume part of the following declaration.
function declarations(body, text) {
  const units = [];
  let boundary = true;
  for (const node of body) {
    const exported = node.type === 'ExportNamedDeclaration';
    const item = exported ? node.declaration : node;
    let id, kind;
    if (item?.type === 'FunctionDeclaration' || item?.type === 'ClassDeclaration') {
      id = item.id;
      kind = item.type;
    } else if (
      item?.type === 'VariableDeclaration' &&
      item.declarations.length === 1 &&
      text[node.end - 1] === ';'
    ) {
      id = item.declarations[0].id;
      kind = item.kind;
    }
    const stable = id?.type === 'Identifier';
    if (boundary && stable) {
      units.push({
        start: node.start,
        end: node.end,
        key: (exported ? 'export ' : '') + kind + ' ' + id.name,
      });
    }
    boundary = stable;
  }
  return units;
}

function parse(Grammar, text, path, ts, print, sourceType) {
  const result = { spans: [], folds: [], calls: [], imports: [], units: [], print };
  const parser = new Grammar(
    {
      sourceType,
      ecmaVersion: 'latest',
      locations: ts,
      allowReturnOutsideFunction: /\.cjs$/i.test(path),
      onToken:
        ts && print
          ? (t) => {
              if (t.end > t.start) result.spans.push(t.start, t.end);
            }
          : undefined,
    },
    text,
  );
  if (!ts) Object.assign(parser, result);
  const ast = parser.parse();
  if (ts) visit(ast, result);
  else if (
    print &&
    sourceType === 'module' &&
    !result.imports.length &&
    text.length <= 16384 &&
    ast.body.length <= 512
  )
    result.units = declarations(ast.body, text);
  return result;
}

export function script(text, path, print) {
  const ts = /\.[cm]?ts$/i.test(path);
  const grammar = ts ? use('typescript').grammar(/\.d\.[cm]?ts$/i.test(path)) : JavaScript;
  try {
    return parse(grammar, text, path, ts, print, 'module');
  } catch (error) {
    // Classic scripts may use syntax prohibited in strict modules.
    if (!ts && !/\.mjs$/i.test(path)) {
      try {
        return parse(grammar, text, path, false, print, 'script');
      } catch {}
    }
    return { error: error.message, offset: error.pos || 0 };
  }
}
