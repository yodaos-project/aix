const assert = require('node:assert/strict');
const cases = [];
function test(name, files, verify = (report) => assert.deepEqual(report.diagnostics, []), verifyChecks) {
  cases.push({name, files: {'app.json': '{"pages":[]}', ...files}, verify, verifyChecks});
}
const hasCode = (code) => (report) => assert(report.diagnostics.some((diagnostic) => diagnostic.code === code), JSON.stringify(report));

test('checks SVG mismatches in both directions without decoding matching SVGs', {
  'a.PNG': '<?xml version="1.0"?>\n<!-- icon --><svg/>',
  'b.SVG': 'GIF89a',
  'c.svg': '<svg/>',
  'd.png': '<svgx/>',
}, ({ diagnostics }) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code, d.severity]), [
    ['a.PNG', 'AIX051', 'warning'],
    ['b.SVG', 'AIX051', 'warning'],
  ]);
  assert.match(diagnostics[0].message, /detected SVG/);
  assert.match(diagnostics[1].message, /detected GIF/);
});
test('accepts TypeScript type mismatches without a type environment', {
  'value.ts': 'export const value: number = 1;',
  'main.ts': 'import {value} from "./value"; const text: string = value; console.log(text);',
});
test('does not resolve imports or validate TypeScript compiler options', {
  'tsconfig.json': '{"extends":"missing-config","compilerOptions":{"strict":"yes","types":["unavailable-types"]}}',
  'main.ts': 'import {missing} from "unavailable-package"; const value: number = "bad";',
});
test('checks JavaScript syntax', {
  'broken.js': 'const value = ;',
}, hasCode('AIX029'));
test('checks TypeScript syntax', {
  'broken.ts': 'const value: number = ;',
}, hasCode('AIX029'));
test('maps inline syntax errors after Unicode and ignores comments and def blocks', {
  'main.ink': '<!-- 😀 <script lang="ts">fake = ;</script> --><script def>{"title":"text"}</script>\n<page><text /></page>\n<script setup lang = "ts">const emoji = "😀"; const count: number = ;</script>',
}, (report) => {
  assert.equal(report.diagnostics.length, 1);
  const diagnostic = report.diagnostics[0];
  assert.equal(diagnostic.code, 'AIX029');
  assert.equal(diagnostic.path, 'main.ink');
  assert.equal(diagnostic.line, 3);
});
test('checks adjacent Ink scripts independently', {
  'main.ink': '<script lang="ts">const count = 1</script><script lang="ts">const count: string = "text"</script>',
});
test('uses shared SFC attributes and preserves diagnostic spans', {
  'app.json': '{"pages":["pages/home"]}',
  'pages/home.ink': '<!-- 😀 > <script def>{invalid}</script> -->\n<script def>{"description":"Home"}</script><page><view /></page>\n<script setup data-note="example def text >" lang = \'ts\'>\nconst value: number = ;\n</script>',
}, (report) => {
  assert.equal(report.diagnostics.length, 1);
  const diagnostic = report.diagnostics[0];
  assert.equal(diagnostic.code, 'AIX029');
  assert.equal(diagnostic.path, 'pages/home.ink');
  assert.equal(diagnostic.line, 4);
  assert.equal(diagnostic.column, 23);
});
test('checks CommonJS and TypeScript declaration syntax', {
  'helper.cjs': 'module.exports = 1;',
  'main.cts': 'import value = require("helper"); export = value;',
  'types.d.cts': 'declare const value: number; export = value;',
});
test('honors nested ignore rules', {
  '.aixignore': 'ignored.ts\nnode_modules/',
  'ignored.ts': 'const broken = ;',
  'node_modules/example/index.d.ts': 'invalid syntax #',
  'nested/.aixignore': 'broken.js',
  'nested/broken.js': 'const broken = ;',
  'main.ts': 'import value from "./ignored"; void value;',
});
test('excludes local cache directories in every host', {
  '.aix/cache.ts': 'const broken = ;',
  '.aix/broken.json': '{invalid',
  'main.ts': 'const count: number = 1;',
});
test('validates JSON syntax', {
  'broken.json': '{invalid',
}, ({diagnostics}) => {
  assert.equal(diagnostics.length, 1);
  const {code, path, line, column, message} = diagnostics[0];
  assert.deepEqual([code, path, line, column], ['AIX001', 'broken.json', 1, 2]);
  assert.match(message, /in JSON at position 1$/);
});
test('reports malformed inline JSON at its position in the Ink file', {
  'app.json': '{"pages":["home"]}',
  'home.ink': '<page><view/></page>\n<script def>{\n  invalid\n}</script>',
}, ({diagnostics}) => {
  assert.equal(diagnostics.length, 1);
  const {code, path, line, column, message} = diagnostics[0];
  assert.deepEqual([code, path, line, column], ['AIX014', 'home.ink', 3, 3]);
  assert.match(message, /in JSON at position 4$/);
});
test('checks Page entry structure', {
  'app.json': '{"pages":["missing"]}',
}, hasCode('AIX016'));
test('requires a non-blank description or navigationBarTitleText on every Page', {
  'app.json': '{"pages":["home","detail","empty","card","search"],"window":{"navigationBarTitleText":"App"}}',
  'home.ink': '<page><view /></page>',
  'detail.json': '{"description":null,"navigationBarTitleText":""}',
  'detail.wxml': '<view />',
  'empty.ink': '<script def>{"description":"  "}</script><page><view /></page>',
  'card.ink': '<script def>{"navigationBarTitleText":"Card"}</script><page><view /></page>',
  'search.json': '{"description":"Search"}',
  'search.wxml': '<view />',
}, (report) => {
  assert.deepEqual(report.diagnostics.map(({ code, severity, path }) => [code, severity, path]), [
    ['AIX050', 'error', 'detail.json'],
    ['AIX050', 'error', 'empty.ink'],
    ['AIX050', 'error', 'home.ink'],
  ]);
}, (checks) => {
  const structure = checks.find((check) => check.id === 'structure');
  assert.equal(structure.status, 'failed');
  assert.equal(structure.errors, 3);
});
test('checks the default Page path and both forms of Page target declaration', {
  'app.json': '{"pages":["home","detail","card"],"entryPagePath":"other"}',
  'home.ink': '<script def>{"description":"Home","target":"_widget"}</script><page><view /></page>',
  'detail.json': '{"navigationBarTitleText":"Detail","target":false}',
  'detail.wxml': '<view />',
  'card.ink': '<script def>{"description":"Card","target":"_inline"}</script><page><view /></page>',
}, (report) => {
  assert.deepEqual(report.diagnostics.map(({ code, path }) => [code, path]), [
    ['AIX048', 'app.json'], ['AIX049', 'detail.json'], ['AIX049', 'home.ink'],
  ]);
});
test('checks traditional Page markup in the shared engine', {
  'app.json': '{"pages":["home"]}',
  'home.json': '{"description":"Home"}',
  'home.wxml': '<view',
}, hasCode('AIX036'), (checks) => {
  assert.equal(checks.find((check) => check.id === 'structure').status, 'failed');
  assert.match(checks.find((check) => check.id === 'json').label, /3 files/);
});
function schemaPages(schemas) {
  const files = {'app.json': JSON.stringify({pages: Object.keys(schemas)})};
  for (const [page, data] of Object.entries(schemas)) {
    files[page + '.json'] = JSON.stringify({description: page, schema: {data}});
    files[page + '.wxml'] = '<view/>';
  }
  return files;
}
// These run consecutively in the same browser and Worker. An overflow must
// never seed the successful schema cache with JSON.stringify(Infinity) = null.
function numericPage(minimum) {
  return {
    'app.json': '{"pages":["home"]}',
    'home.ink': '<script def>{"description":"Home","schema":{"data":{"type":"number",\n"minimum":' +
      minimum + '}}}</script><page><view/></page>',
  };
}
test('rejects overflowing numbers at the original JSON and Ink positions', {
  ...numericPage('1e400'),
  'bad.json': '{"values":["1e400",\n -2E+399]}',
}, ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code, d.line, d.column]), [
    ['bad.json', 'AIX001', 2, 8],
    ['home.ink', 'AIX014', 2, 15],
  ]);
  for (const d of diagnostics) assert.match(d.message, /number out of range/);
});
test('rejects a null limit after checking an overflowing limit', numericPage('null'), hasCode('AIX047'));
test('accepts large finite limits and numeric strings', {
  ...numericPage('1e308'),
  'values.json': '{"str":"1e400","max":1.7976931348623157e308,"small":1e-400}',
});
test('rejects unpaired surrogate escapes in keys, values and Page definitions', {
  'app.json': '{"pages":["high","low"]}',
  'high.ink': '<script def>{"description":"\\uD800"}</script><page><view/></page>',
  'low.ink': '<script def>{"description":"\\udc00"}</script><page><view/></page>',
  'key.json': '{"\\uDBFF":true}',
  'overwritten.json': '{"x":["\\udfff"],"x":null}',
}, ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code, d.column]), [
    ['high.ink', 'AIX014', 35], ['key.json', 'AIX001', 9],
    ['low.ink', 'AIX014', 34], ['overwritten.json', 'AIX001', 13],
  ]);
});
test('accepts paired surrogates, literal backslashes and escapes in executable scripts', {
  'app.json': '{"pages":["home"]}',
  'home.ink': '<script def>{"description":"\\uD83D\\ude00"}</script><page><view/></page><script>let s="\\uD800"</script>',
  'values.json': '{"\\\\uDC00":"\\\\uD800","emoji":"😀","repeated":1,"repeated":2}',
});
test('checks reader nesting limits and duplicate typed Page fields', {
  'app.json': '{"pages":["home","other"]}',
  'home.ink': '<script def>{"description":"one","descripti\\u006fn":"two"}</script><page><view/></page>',
  'other.json': '{"description":"Page","schema":{"data":{},"data":true}}',
  'other.wxml': '<view/>',
  'deep.json': '['.repeat(128) + ']'.repeat(128),
  'valid.json': '['.repeat(127) + JSON.stringify('['.repeat(128)) + ']'.repeat(127),
}, ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code]), [
    ['deep.json', 'AIX001'], ['home.ink', 'AIX014'], ['other.json', 'AIX001'],
  ]);
});
test('selects Page metadata by exact archive path even with an uppercase Ink suffix', {
  'app.json': '{"pages":["home"]}',
  'home.INK': '<page><view/></page>',
  'home.json': '{"description":"old","description":"new"}',
  'home.wxml': '<view/>',
}, ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code]), [['home.json', 'AIX001']]);
});
test('rejects repeated fields in each typed Widget, window and locale object', {
  'app.json': '{"pages":[],"widgets":[{"path":"card","family":"1x2","f\\u0061mily":"1x1"}]}',
  'card.ink': '<script def>{"widget":{"family":"1x1"}}</script><widget><view/></widget>',
  'app.en.json': '{"widgets":{"card":{"description":"old","description":"new"}}}',
  'app.fr.json': '{"widgets":{"card":{"displayName":"A","displayName":"B"}}}',
}, ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code, d.message.split(' ').pop()]), [
    ['app.en.json', 'AIX001', 'description'], ['app.fr.json', 'AIX001', 'displayName'],
    ['app.json', 'AIX001', 'family'],
  ]);
});
test('rejects a repeated window title', {
  'app.json': '{"pages":[],"window":{"navigationBarTitleText":"old","navigationBarTitleText":"new"}}',
}, hasCode('AIX001'));
test('isolates sibling Widget fields and preserves arbitrary JSON map keys', {
  'app.json': '{"pages":[],"widgets":[{"path":"a","family":"1x1"},{"path":"b","family":"1x1"}]}',
  'a.ink': '<script def>{"widget":{"family":"1x1"}}</script><widget><view/></widget>',
  'b.ink': '<script def>{"widget":{"family":"1x1"}}</script><widget><view/></widget>',
  'app.en.json': '{"widgets":{"a":{"displayName":"A"},"b":{"displayName":"B"}}}',
  'misc.json': '{"widgets":{"a":{"description":"old","description":"new"}}}',
});
test('matches the reader on both sides of the finite f64 boundary', {
  ...numericPage('1.7976931348623158e308'),
  'negative.json': '[-17976931348623158E+292]',
  'accepted.json': '[1.7976931348623157e308,-1.7976931348623157e308,1.79769313486231581e308]',
}, ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code]), [
    ['home.ink', 'AIX014'], ['negative.json', 'AIX001'],
  ]);
});
for (const draft of ['04', '06', '07']) {
  const page = values => '{"description":"Home","schema":{"data":{"$schema":"http://json-schema.org/draft-' +
    draft + '/schema#","items":[{"enum":[18446744073709551614,18446744073709551615]}],' +
    '"properties":{"id":{"enum":[' + values + ']}}}}}';
  // These two documents round to the same JS values and run in one session.
  for (const duplicate of [false, true]) {
    const next = duplicate ? '9007199254740992' : '9007199254740993';
    const data = page('9007199254740992,' + next + ',"9007199254740992",' +
      '{"id":-9007199254740992},{"id":-9007199254740993}');
    test('draft ' + draft + (duplicate ? ' rejects equal large integers' : ' preserves distinct large integers'), {
      'app.json': '{"pages":["home","card"]}',
      'home.ink': '<script def>' + data + '</script><page><view/></page>',
      'card.json': data,
      'card.wxml': '<view/>',
    }, ({diagnostics}) => {
      assert.deepEqual(diagnostics.map(d => [d.path, d.code]),
        duplicate ? [['card.json', 'AIX047'], ['home.ink', 'AIX047']] : []);
    });
  }
}
const nodeId = 'https://example.invalid/node';
const resources = {$defs: {node: {$id: nodeId, $dynamicAnchor: 'node', type: 'string'}}};
test('resolves 2020-12 dynamic references within the same document', schemaPages({
  absolute: {...resources, $dynamicRef: nodeId + '#node'},
  relative: {...resources, $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://example.invalid/root', properties: {value: {$dynamicRef: 'node#node'}}},
  recursive: {$dynamicAnchor: 'node', properties: {next: {$dynamicRef: '#node'}}},
  rooted: {$id: nodeId, $dynamicAnchor: 'node', properties: {next: {$dynamicRef: nodeId + '#node'}}},
  annotation: {examples: [{$dynamicRef: 'https://example.invalid/missing'}]},
  static: {...resources, $ref: nodeId + '#node'},
  sibling: {...resources, $ref: '#/$defs/node', $dynamicRef: nodeId + '#missing'},
  missing: {$dynamicRef: '#missing'},
  // The previous documents' IDs must not resolve against this unrelated node.
  unrelated: {$defs: {node: {type: 'number'}}, $dynamicRef: nodeId + '#node'},
}), ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code]),
    ['missing', 'sibling', 'unrelated'].map(p => [p + '.json', 'AIX047']));
});
test('defaults to 2020-12 and checks nested schema keywords', schemaPages({
  defs: {$defs: {entry: {type: 'bogus'}}},
  deps: {dependentRequired: {a: 'b'}},
  min: {minContains: 'two'},
  prefix: {type: 'array', prefixItems: [{type: 'bogus'}]},
  tuple: {type: 'array', items: [{type: 'integer'}]},
  unevaluated: {unevaluatedProperties: 42},
  valid: {type: 'array', prefixItems: [{type: 'integer'}], items: false},
}), ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code]),
    ['defs', 'deps', 'min', 'prefix', 'tuple', 'unevaluated'].map(p => [p + '.json', 'AIX047']));
});
test('honors explicit schema drafts independently of the default', schemaPages({
  four: {$schema: 'http://json-schema.org/draft-04/schema#', minimum: 0, exclusiveMinimum: true},
  six: {$schema: 'http://json-schema.org/draft-06/schema#', exclusiveMinimum: 0},
  seven: {$schema: 'http://json-schema.org/draft-07/schema#', items: [{type: 'integer'}]},
  nineteen: {$schema: 'https://json-schema.org/draft/2019-09/schema', items: [{type: 'integer'}]},
  twenty: {$schema: 'https://json-schema.org/draft/2020-12/schema', prefixItems: [{type: 'integer'}]},
  badFour: {$schema: 'http://json-schema.org/draft-04/schema#', exclusiveMinimum: 0},
  badSix: {$schema: 'http://json-schema.org/draft-06/schema#', exclusiveMinimum: true},
  unknown: {$schema: 'https://example.invalid/2020-12/schema', type: 'string'},
}), ({diagnostics}) => {
  assert.deepEqual(diagnostics.map(d => [d.path, d.code]),
    ['badFour', 'badSix', 'unknown'].map(p => [p + '.json', 'AIX047']));
});
test('shares schema permission and syntax diagnostics', {
  'app.json': '{"pages":["pages/home"]}',
  'pages/home.ink': '<script def>{"description":"Home","schema":{"data":{"properties":{"count":{"type":"invalid"}}}}}</script><page><view /></page><script lang="ts">const count: number = "bad"; navigator.geolocation.getCurrentPosition(() => {});</script>',
  'broken.js': 'const value = ;',
}, (report) => {
  for (const code of ['AIX027', 'AIX029', 'AIX047']) hasCode(code)(report);
  assert(!report.diagnostics.some((diagnostic) => ['AIX048', 'AIX049'].includes(diagnostic.code)));
});
test('validates nested schema keywords patterns and local references', {
  'app.json': '{"pages":["home"]}',
  'home.ink': '<script def>{"description":"Home","schema":{"data":{"type":"object","properties":{"count":{"$ref":"#/$defs/count"}},"$defs":{"count":{"type":"integer","minimum":0}}}}}</script><page><view /></page>',
});
test('rejects unresolved external schema references without fetching', {
  'app.json': '{"pages":["home"]}',
  'home.ink': '<script def>{"description":"Home","schema":{"data":{"$ref":"https://example.invalid/schema"}}}</script><page><view /></page>',
}, hasCode('AIX047'));
test('keeps warning-only reports successful', {
  'main.ts': 'fetch("https://example.com");',
}, (report) => {
  assert.equal(report.diagnostics.length, 1);
  assert.equal(report.diagnostics[0].code, 'AIX033');
  assert.equal(report.diagnostics[0].severity, 'warning');
});
test('lists each completed check with its actual work count', {
  'app.json': '{"pages":["home"]}',
  'home.ink': '<script def>{"description":"Home","schema":{"data":{"type":"object"}}}</script><page><view /></page><script lang="ts">const count: number = "unchecked";</script>',
}, undefined, (checks) => {
  assert.equal(checks.length, 5);
  assert(checks.every((check) => check.status === 'passed'), JSON.stringify(checks));
  assert.match(checks.find((check) => check.id === 'syntax').label, /1 script/);
  assert.match(checks.find((check) => check.id === 'schemas').label, /1 schema/);
});
test('skips checks without scripts or schemas', {}, undefined, (checks) => {
  for (const id of ['syntax', 'schemas']) assert.equal(checks.find((check) => check.id === id).status, 'skipped', id);
  for (const id of ['json', 'structure', 'permissions']) assert.equal(checks.find((check) => check.id === id).status, 'passed', id);
});
test('does not pass source checks blocked by invalid app metadata', {
  'app.json': 'null',
  'main.ts': 'const broken = ;',
}, hasCode('AIX004'), (checks) => {
  assert.equal(checks.find((check) => check.id === 'structure').status, 'failed');
  for (const id of ['syntax', 'permissions', 'schemas']) assert.equal(checks.find((check) => check.id === id).status, 'skipped', id);
});
test('keeps successful checks alongside schema and permission issues', {
  'app.json': '{"pages":["home"]}',
  'home.ink': '<script def>{"description":"Home","schema":{"data":{"type":"invalid"}}}</script><page><view /></page><script lang="ts">const count: number = "unchecked"; fetch("https://example.com");</script>',
}, hasCode('AIX047'), (checks) => {
  for (const id of ['json', 'structure', 'syntax']) assert.equal(checks.find((check) => check.id === id).status, 'passed', id);
  assert.equal(checks.find((check) => check.id === 'schemas').status, 'failed');
  assert.equal(checks.find((check) => check.id === 'permissions').status, 'warning');
});
test('does not pass permission analysis blocked by syntax errors', {
  'broken.js': 'const count = ;',
}, hasCode('AIX029'), (checks) => {
  assert.equal(checks.find((check) => check.id === 'syntax').status, 'failed');
  assert.equal(checks.find((check) => check.id === 'permissions').status, 'skipped');
});

module.exports = cases;
