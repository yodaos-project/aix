const assert = require('node:assert/strict');
const path = require('node:path');

async function exercise(api) {
  const { AIX } = api ?? (await import('./index.js'));
  const file = (path, text) => ({ path, data: new TextEncoder().encode(text) });
  const options = { buildId: 'optimize-test', optimize: false };
  const app = file('app.json', '{"pages":[]}');
  const pack = async (files) => {
    if (api) {
      const out = api.pack_aix_from_source([app, ...files], options.buildId);
      try {
        return new api.AixReaderWasm(out.data);
      } finally {
        out.free();
      }
    }
    const out = await AIX.packFromSource([app, ...files], options);
    return AIX.From(out.data);
  };
  const source = async (text, name = 'app.js') => {
    const reader = await pack([file(name, text)]);
    try {
      return new TextDecoder().decode(api ? reader.read_file(name) : reader.readFile(name));
    } finally {
      if (api) reader.free();
    }
  };
  const check = async (files) =>
    (api ? api.check_aix_from_source(files) : await AIX.checkFromSource(files)).diagnostics;
  const result = {};
  const script = [
    '// comment at the start',
    'const counter = 2;',
    'function empty() { return /* a line\nbreak */ 9; }',
    'const template = `raw  // text ${counter + +counter}`;',
    'const regex = /a\\/b/.test("a/b");',
    'const ratio = 8 / /a/.test("a");',
    'const number = (1 + 2).toString();',
    'function adjacent() { return(1) + 2; }',
    'export const values = [empty(), template, regex, ratio, number, adjacent()];',
  ].join('\n');
  const code = await source(script);
  if (code.includes('comment at the start')) throw Error('comments were retained');
  // Only the literal test module above is imported.
  const mod = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(code));
  result.values = JSON.stringify(mod.values);
  result.changed = [];
  for (const n of [1, 1, 2, 1]) {
    result.changed.push(await source('export const value = ' + n + ' + 2;'));
  }
  const prefix = Array.from(
    { length: 100 },
    (_, i) => 'export function f' + i + '(x) { return x + ' + i + '; }',
  ).join('\n');
  const edit = (body) => source(prefix + '\n' + body, 'edited.js');
  await edit('export const answer = 0;');
  for (const body of [
    'export const answer = f10(32);',
    'export { f1 as first };',
    '/abc/.test("abc");',
    'export const answer = 6 * 7;',
  ]) {
    const actual = await edit(body);
    const fresh = await source(prefix + '\n' + body, 'fresh-' + body.length + '.js');
    if (actual !== fresh) throw Error('Incremental JS differs from a full parse');
  }
  for (const invalid of ['const f0 = 2;', 'export {f2 as f0};', 'export {unknown};', 'let z = ;']) {
    try {
      await edit(invalid);
      throw Error('Invalid suffix accepted');
    } catch (e) {
      if (!String(e).includes('edited.js')) throw e;
    }
  }
  const changedHead = prefix.replace('x + 0', 'x + 1000') + '\nexport const last = f0(1);';
  if ((await source(changedHead, 'edited.js')) !== (await source(changedHead, 'head.js')))
    throw Error('Stale JS prefix');
  let serial = 0;
  for (const value of ['1', '2000', '2 + 3', '/x/.test("x")']) {
    const edited = 'export const start = ' + value + ';\n' + prefix;
    const expected = await source(edited, 'full-' + serial++ + '.js');
    if ((await source(edited, 'top.js')) !== expected) throw Error('Stale JS suffix');
  }
  let middle = prefix;
  for (const i of [54, 99, 0, 27, 53]) {
    middle = middle.replace('x + ' + i + ';', 'x + ' + (i * 99 + 12) + ';');
    const expected = await source(middle, 'whole-' + serial++ + '.js');
    if ((await source(middle, 'middle.js')) !== expected) throw Error('Stale declaration offsets');
  }
  for (const decl of ['const f2 = 0;', 'export { f3 as f0 };', 'const start = ;']) {
    try {
      await source(decl + '\n' + prefix, 'top.js');
      throw Error('Invalid prefix accepted');
    } catch (e) {
      if (!String(e).includes('top.js')) throw e;
    }
  }
  await edit('export const answer = 1;');
  if (!(await edit('import { z } from "./lib.js";')).includes('./lib.js'))
    throw Error('Missing import after incremental edit');
  const annotated = 'export const value: number = 1 + 2;';
  result.ts = await source(annotated, 'script.ts');
  try {
    await source(annotated, 'script.js');
    throw Error('TS parsed as JS');
  } catch (e) {
    if (!String(e).includes('script.js')) throw e;
  }
  result.generic = await source(
    'export const identity = <T>(x: T) => x; const out = identity<number>(7);',
    'types.ts',
  );
  result.calls = (
    await check([
      app,
      file('app.js', 'navigator.mediaDevices.getUserMedia({ audio: true, video: false });'),
    ])
  ).map((d) => d.code);
  result.schemas = [];
  for (const data of [
    { type: 'string', pattern: '^[a-z]+$' },
    { type: 'string', pattern: '^[a-z]+$' },
    { type: 'string', pattern: '[' },
    { properties: { nested: { minimum: 'x' } } },
    { $defs: { item: { type: 'string' } }, $ref: '#/$defs/item' },
    { $ref: '#/$defs/item' },
    { $id: 'https://test.invalid/s', type: 'object' },
    { $ref: 'https://test.invalid/s' },
  ]) {
    const diagnostics = await check([
      file('app.json', '{"pages":["home"]}'),
      file('home.json', JSON.stringify({ description: 'Page', schema: { data } })),
      file('home.wxml', '<view/>'),
    ]);
    result.schemas.push(diagnostics.map((d) => d.code));
  }
  return result;
}

module.exports = async function optimized(browser, url, cli) {
  const page = await browser.newPage();
  const requests = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  try {
    await page.goto(url);
    const result = await page.evaluate(exercise);
    assert.deepEqual(
      result,
      await exercise(require(path.join(path.dirname(cli), 'pkg/aix_web.js'))),
    );
    assert.deepEqual(JSON.parse(result.values), [null, 'raw  // text 4', true, 8, '3', 3]);
    assert.deepEqual(
      result.changed,
      [3, 3, 4, 3].map((n) => 'export const value=' + n + ';'),
    );
    assert.equal(result.ts, 'export const value:number=3;');
    assert.match(result.generic, /identity<number>\(7\)/);
    assert.deepEqual(result.calls, ['AIX027']);
    assert.deepEqual(result.schemas, [
      [],
      [],
      ['AIX047'],
      ['AIX047'],
      [],
      ['AIX047'],
      [],
      ['AIX047'],
    ]);
    assert(!requests.includes('/pkg/aix_web.js'), 'SDK loaded the eager compatibility entry');
    for (const name of ['schema', 'typescript']) {
      assert.equal(requests.filter((p) => p.startsWith('/pkg/' + name + '-')).length, 1);
    }
    assert(!requests.some((p) => /^\/pkg\/(media|jschardet)-/.test(p)));
    console.log('ok - lazy SDK, JS/TS semantics, script and schema cache isolation');
  } finally {
    await page.close();
  }
};
