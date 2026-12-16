const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const file = (path, data) => ({ path, data: Buffer.from(data) });
const app = file('app.json', '{"pages":[]}');
const attrs = "type:'audio',progressive:'prefer'";
const audio = fs.readFileSync(path.join(__dirname, '../data/tone-flat.m4a'));

module.exports = (api) => {
  const discover = (...files) => new api.ProgressivePackWasm([app, ...files], true, '*');
  const script = (text) => discover(file('app.js', text));
  for (const [text, message] of [
    ['import(p,{with:{' + attrs + '}})', /literal path/],
    ["import('./x',{with:{" + attrs + ',extra:1}})', /literal with object/],
    ["import x from './x' with {progressive:'prefer'}", /only type and progressive/],
    ["import x from './x' with {type:'audio',progressive:'yes'}", /expected progressive/],
    ["import x from './x' with {type:'text',progressive:'prefer'}", /requires type/],
    ...[
      ['x', /package-root/],
      ['/.', /path is empty/],
      ['/META-INF/x', /metadata/],
      ['./missing', /missing progressive source/],
    ].map(([uri, error]) => ["import x from '" + uri + "' with {" + attrs + '};', error]),
  ])
    assert.throws(() => script(text), message);
  const ordinary = script("import('./module.js')");
  assert.deepEqual(ordinary.candidates(), []);
  ordinary.free();

  const inline = file(
    'home.ink',
    '<script lang="ts">import sound from "/x" with {' + attrs + '};</script>',
  );
  const invalid = discover(inline, file('x', 'broken'));
  const [candidate] = invalid.candidates();
  assert.equal(candidate.progressiveSupport.supported, false);
  assert.throws(() => invalid.prepare(candidate.id), /x: /);
  assert.throws(() => invalid.prepare('missing'), /unknown asset/);
  assert.throws(() => invalid.finalize({ missing: {} }, 'id'), /unknown asset/);
  for (const [delivery, message] of [
    ['remote', /invalid asset/],
    ['progressive', /no prepared plan/],
  ]) {
    assert.throws(() => invalid.finalize({ [candidate.id]: { delivery } }, 'id'), message);
  }
  const fallback = invalid.finalize({}, 'id');
  assert.equal(fallback.progressiveAssets[0].delivery, 'embedded');
  const reader = new api.AixReaderWasm(fallback.data);
  assert.deepEqual(Buffer.from(reader.read_file('x')), Buffer.from('broken'));
  assert.match(Buffer.from(reader.read_file('home.ink')).toString(), /__aix_asset_refs/);
  reader.free();
  fallback.free();
  invalid.free();

  // Equal media at two paths share an asset version and must agree on locators.
  const pair = discover(
    inline,
    file('x', audio),
    file('y', audio),
    file('second.js', "import sound from './y' with {" + attrs + '};'),
  );
  const decisions = {};
  const [a, b] = pair.candidates();
  for (const { id } of [a, b]) {
    const plan = pair.prepare(id);
    assert.deepEqual(pair.prepare(id), plan);
    decisions[id] = {
      delivery: 'progressive',
      planId: plan.id,
      receipt: {
        uploadId: 'upload',
        assetVersion: plan.assetVersion,
        objects: plan.remoteObjects.map(({ id, sha256, size }) => ({
          id,
          sha256,
          size,
          url: 'https://example.org/' + id,
        })),
      },
    };
  }
  const result = pair.finalize(decisions, 'id');
  assert.equal(result.progressiveAssets.length, 2);
  assert.equal(result.progressiveAssets[0].assetVersion, result.progressiveAssets[1].assetVersion);
  result.free();
  const object = decisions[b.id].receipt.objects[0];
  object.url += '/different';
  assert.throws(() => pair.finalize(decisions, 'id'), /conflicting receipts/);
  object.id = 'unknown';
  assert.throws(() => pair.finalize(decisions, 'id'), /unexpected upload receipt object/);
  pair.free();
};
