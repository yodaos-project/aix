// The same public entry points run in a real browser and in the CLI package.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const jpeg = require('jpeg-js');
const png = require('fast-png');
const { createFile } = require('mp4box');

function images() {
  const data = Uint8Array.from({ length: 128 * 128 * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : (i * 31 + (i >> 8)) % 256,
  );
  const image = { width: 128, height: 128, data };
  return {
    png: [...png.encode(image, { zlib: { level: 0 } })],
    jpeg: [...jpeg.encode(image, 100).data],
  };
}

async function contract({ images, seed }, api) {
  api ??= await import('./pkg/aix_web.js');
  const encode = (s) => new TextEncoder().encode(s);
  const text = (b) => new TextDecoder().decode(b);
  const assert = (v, msg) => {
    if (!v) throw new Error(msg);
  };
  const raw = (path, data) => ({ path, data: typeof data === 'string' ? encode(data) : data });
  const app = raw('app.json', '{"pages":[]}');
  const files = [
    app,
    raw('图.png', Uint8Array.from(images.png)),
    raw('a.jpg', Uint8Array.from(images.jpeg)),
    raw('a.txt', 'test'),
    raw('𐀀.txt', 'a'),
    raw('.txt', 'b'),
    raw('Z/a', ''),
    raw('large.json', '{ "n": 18446744073709551615, "s": "ab  cd" }'),
  ];
  function throws(run, re) {
    try {
      run();
    } catch (e) {
      if (re.test(String(e))) return;
      throw e;
    }
    throw new Error('Expected error ' + re);
  }
  const outputs = [];
  for (const level of [1, 2, 3]) {
    const packed = api.pack_aix_signed(files, 'roundtrip', Uint8Array.from(seed), '*', { level });
    const reader = new api.AixReaderWasm(packed.data);
    try {
      const manifest = JSON.parse(text(reader.read_file('META-INF/aix/manifest.json')));
      const key = reader.read_file('META-INF/aix/public-key.ed25519');
      assert(
        reader.verify_signature(key) === manifest.package_id,
        'signature, byte order or package id',
      );
      assert(
        text(reader.read_file('large.json')) === '{"n":18446744073709551615,"s":"ab  cd"}',
        'JSON data changed',
      );
      for (const name of ['图.png', 'a.jpg']) {
        const report = packed.report.files.find((f) => f.path === name);
        assert(
          report.output_size <= report.original_size && report.status === 'optimized',
          'image optimizer ' + name,
        );
      }
      outputs.push({ png: [...reader.read_file('图.png')], jpeg: [...reader.read_file('a.jpg')] });
    } finally {
      reader.free();
      packed.free();
    }
  }
  for (const name of [
    '../app.json',
    'x//y',
    'META-INF/aix/manifest.json',
    'VERSION',
    '__aix_asset_refs/x',
  ]) {
    throws(() => api.pack_aix([app, raw(name, 'x')], 'id'), /path|generated/);
  }
  throws(() => api.pack_aix_from_source([app, raw('./app.json', '{}')], 'id'), /duplicate/);
  throws(() => api.pack_aix([app], 'id', undefined, true), /optimize/);
  throws(() => api.prepare_aix_check(null), /array/);
  throws(() => api.pack_aix([app, raw('x.json', '{')], 'id'), /Invalid JSON/);
  throws(() => api.pack_aix([app, raw('x.json', '[1e400]')], 'id'), /x.json.*number out of range/);
  const pageFiles = (description) => [
    raw('app.json', '{"pages":["home"]}'),
    raw('home.ink', '<script def>{"description":"' + description +
      '","schema":{"data":{}}}</script><page><view/></page><script>let s="\\uD800"</script>'),
  ];
  for (const invalid of ['\\uD800', '\\udc00', '\\uDBFF\\u0041']) {
    throws(() => api.pack_aix_from_source(pageFiles(invalid), 'id'), /home\.ink.*surrogate/);
    throws(() => api.pack_aix([app, raw('x.json', '["' + invalid + '"]')], 'id'), /x\.json.*surrogate/);
  }
  for (const [source, description] of [['\\uD83D\\uDE00', '😀'], ['\\\\uD800', '\\uD800']]) {
    const inputs = pageFiles(source);
    assert(!api.check_aix_from_source(inputs).diagnostics.length, 'valid Unicode rejected');
    const archive = api.pack_aix_from_source(inputs, 'id');
    const read = new api.AixReaderWasm(archive.data);
    try {
      const { diagnostics, pages, tools } = read.resolve_metadata();
      assert(!diagnostics.length && pages[0].description === description, 'Page text changed');
      assert(tools[0].function.description === description, 'tool text changed');
    } finally {
      read.free();
      archive.free();
    }
  }
  throws(() => api.pack_aix([app, raw('deep.json', '['.repeat(128) + ']'.repeat(128))], 'id'),
    /deep\.json.*recursion limit/);
  throws(() => api.pack_aix_from_source(pageFiles('a","descripti\\u006fn":"b'), 'id'),
    /home\.ink.*duplicate field description/);
  throws(() => api.pack_aix([raw('app.json', '{"pages":[],"p\\u0061ges":[]}')], 'id'),
    /app\.json.*duplicate field pages/);
  const duplicate = raw('home.json', '{"description":"old","description":"latest"}');
  throws(() => api.pack_aix([raw('app.json', '{"pages":["home"]}'), duplicate], 'id'),
    /home\.json.*duplicate field description/);
  // The reader selects home.ink here. Its companion file is plain JSON.
  const companion = [...pageFiles('Home'), duplicate];
  assert(!api.check_aix_from_source(companion).diagnostics.length, 'checked the wrong Page config');
  const upper = raw('home.INK', '<page><view/></page>');
  const wrongCase = [companion[0], upper, duplicate, raw('home.wxml', '<view/>')];
  throws(() => api.pack_aix(wrongCase, 'id'), /home\.json.*duplicate field description/);
  const both = [...pageFiles('a","description":"b'), upper];
  assert(api.check_aix_from_source(both).diagnostics.some(d => d.code === 'AIX014'), 'missed home.ink');
  throws(() => api.pack_aix(both, 'id'), /home\.ink.*duplicate field description/);
  // Recreate a legacy package by changing the Ink filename in both ZIP
  // headers. Optimization must select the JSON Page after that change.
  const legacy = api.pack_aix([...companion, raw('home.wxml', '<view/>')], 'id');
  try {
    const archive = legacy.data.slice();
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    let changed = 0;
    for (let i = 0; i + 54 <= archive.length; i++) {
      const sig = view.getUint32(i, true);
      const name = sig === 0x04034b50 ? i + 30 : sig === 0x02014b50 ? i + 46 : 0;
      if (name && text(archive.subarray(name, name + 8)) === 'home.ink') {
        archive.set(encode('home.INK'), name);
        changed++;
      }
    }
    assert(changed === 2, 'legacy ZIP headers');
    throws(() => api.optimize_aix(archive, {}), /home\.json.*duplicate field description/);
  } finally {
    legacy.free();
  }
  for (const [file, body, field] of [
    ['app.json', '{"pages":[],"widgets":[{"family":"1x2","family":"1x1"}]}', 'family'],
    ['app.json', '{"pages":[],"window":{"navigationBarTitleText":"A","navigationBarTitleText":"B"}}', 'navigationBarTitleText'],
    ['app.en.json', '{"widgets":{"card":{"description":"A","description":"B"}}}', 'description'],
  ]) {
    const inputs = file === 'app.json' ? [raw(file, body)] : [app, raw(file, body)];
    throws(() => api.pack_aix(inputs, 'id'), new RegExp('duplicate field ' + field));
  }
  const widgets = api.pack_aix([
    raw('app.json', '{"pages":[],"window":{"navigationBarTitleText":"Clock"},"widgets":[{"path":"a","family":"1x1"},{"path":"b","family":"1x2"}]}'),
    raw('app.en.json', '{"widgets":{"a":{"description":"A"},"b":{"description":"B"}}}'),
    raw('a.ink', '<widget><view/></widget>'), raw('b.ink', '<widget><view/></widget>'),
  ], 'id');
  const widgetReader = new api.AixReaderWasm(widgets.data);
  try {
    assert(widgetReader.get_title() === 'Clock', 'window title lost');
    assert(widgetReader.get_widgets('en').map(w => w.description).join() === 'A,B', 'localized Widgets lost');
  } finally {
    widgetReader.free();
    widgets.free();
  }
  const numericPage = (limit) => [
    raw('app.json', '{"pages":["home"]}'),
    raw('home.ink', '<script def>{"description":"1e400","schema":{"data":{"type":"number","minimum":' +
      limit + '}}}</script><page><view/></page>'),
  ];
  for (const sign of ['', '-']) {
    for (const n of ['1e400', '1.7976931348623158e308', '17976931348623158e292']) {
      const inputs = numericPage(sign + n);
      assert(api.check_aix_from_source(inputs).diagnostics.some(d => d.code === 'AIX014'), 'overflow ' + n);
      throws(() => api.pack_aix_from_source(inputs, 'id'), /home.ink.*number out of range/);
    }
    for (const n of ['1e308', '1.7976931348623157e308', '1.79769313486231581e308']) {
      const inputs = numericPage(sign + n);
      assert(!api.check_aix_from_source(inputs).diagnostics.length, 'rejected ' + n);
      const good = api.pack_aix_from_source(inputs, 'id', '*', { json: true });
      const reader = new api.AixReaderWasm(good.data);
      try {
        const metadata = reader.resolve_metadata();
        assert(metadata.diagnostics.length === 0, 'reader rejected finite page metadata');
        const expected = n === '1e308' ? 1e308 : Number.MAX_VALUE;
        assert(metadata.pages[0].data_schema.minimum === (sign ? -expected : expected), 'limit ' + n);
        assert(metadata.tools[0].function.name === 'home', 'tool lost in reader');
        assert(text(reader.read_file('home.ink')).includes(sign + n), 'numeric source changed');
      } finally {
        reader.free();
        good.free();
      }
    }
  }
  throws(() => api.pack_aix([app, raw('x.ts', 'const a = ;')], 'id'), /x.ts/);
  throws(() => api.pack_aix([app, raw('x.png', encode('bad'))], 'id', '*', {}), /PNG/);
  throws(() => api.pack_aix([app, raw('x.jpg', encode('bad'))], 'id', '*', {}), /JPEG/);
  const corrupt = Uint8Array.from(images.png);
  corrupt[corrupt.length - 1] ^= 1;
  throws(() => api.pack_aix([app, raw('x.png', corrupt)], 'id', '*', {}), /PNG/);
  throws(
    () =>
      api.pack_aix_from_source_with_progress([app], 'id', null, null, (event) => {
        if (event.type === 'preparing_files') throw new Error('cancel');
      }),
    /cancel/,
  );
  for (const [path, data] of [
    ['be.ts', [254, 255, 0, 97]],
    ['le.ink', [255, 254, 97, 0]],
    ['u.js', [239, 187, 191, 97]],
  ]) {
    const source = api.collect_aix_source([raw(path, Uint8Array.from(data))]);
    assert(String(source[0].data) === '97', 'BOM conversion');
  }
  const check = (schema) =>
    api.check_aix_from_source([
      raw('app.json', '{"pages":["home"]}'),
      raw('home.json', JSON.stringify({ description: 'ok', schema: { data: schema } })),
      raw('home.wxml', '<view/>'),
    ]).diagnostics;
  for (const schema of [
    false,
    true,
    {},
    null,
    {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $defs: { node: { type: 'object', properties: { next: { $ref: '#/$defs/node' } } } },
      $ref: '#/$defs/node',
    },
  ]) {
    assert(!check(schema).length, 'expected valid schema ' + JSON.stringify(schema));
  }
  for (const schema of [
    42,
    { required: 'name' },
    { items: { minimum: 'zero' } },
    { pattern: '[' },
    { $ref: '#/$defs/missing' },
    { $ref: 'https://example.invalid/x' },
  ]) {
    assert(
      check(schema).some((d) => d.code === 'AIX047'),
      'expected invalid schema ' + JSON.stringify(schema),
    );
  }
  const diagnostics = api.check_aix_from_source([
    raw('app.json', '{"pages":["home"]}'),
    raw(
      'home.ink',
      '<script def>\n{"description":"Home","schema":{"data":{\n"properties":{"你好/a~b":{"type":"invalid"}}}}}\n</script><page/>',
    ),
  ]).diagnostics;
  assert(
    diagnostics.some(
      (d) =>
        d.code === 'AIX047' && d.line === 3 && d.message.includes('/properties/你好~1a~0b/type'),
    ),
    'schema pointer',
  );
  const cyclic = api.check_aix_from_source([
    app,
    ...['a', 'b'].map((k) =>
      raw(
        k + '.ink',
        '<script def>{"component":true,"usingComponents":{"my-card":"' +
          (k === 'a' ? 'b' : 'a') +
          '"}}</script><template><view/></template>',
      ),
    ),
  ]);
  assert(
    cyclic.diagnostics.some((d) => d.code === 'AIX032'),
    'component cycle',
  );
  return outputs;
}

function validateImages(outputs) {
  const original = png.decode(Uint8Array.from(images().png));
  for (const out of outputs) {
    assert.deepEqual(png.decode(Uint8Array.from(out.png)).data, original.data);
    const decoded = jpeg.decode(Uint8Array.from(out.jpeg));
    assert.deepEqual([decoded.width, decoded.height], [128, 128]);
    let squaredError = 0;
    for (let i = 0; i < decoded.data.length; i++)
      squaredError += (decoded.data[i] - original.data[i]) ** 2;
    const psnr = 10 * Math.log10((255 ** 2 * 128 * 128 * 3) / squaredError);
    assert(psnr > 24, 'Unexpected JPEG distortion at ' + psnr + ' dB');
  }
}

// Decode sample tables a second time to check the muxer kept every sample.
function samples(data) {
  const mp4 = createFile();
  const bytes = Uint8Array.from(data).buffer;
  bytes.fileStart = 0;
  mp4.appendBuffer(bytes);
  mp4.flush();
  return mp4
    .getInfo()
    .tracks.map((t) =>
      mp4
        .getTrackSamplesInfo(t.id)
        .map((s) => [
          s.dts,
          s.cts,
          s.duration,
          Buffer.from(data.subarray(s.offset, s.offset + s.size)),
        ]),
    );
}
function media(api) {
  const root = path.resolve(__dirname, 'data');
  for (const name of fs.readdirSync(root).filter((n) => /\.(mp4|m4a)$/.test(n))) {
    const data = fs.readFileSync(path.join(root, name));
    const kind = name.endsWith('.mp4') ? 'video' : 'audio';
    const session = new api.ProgressivePackWasm(
      [
        { path: 'app.json', data: Buffer.from('{"pages":[]}') },
        {
          path: 'app.js',
          data: Buffer.from(
            "const load = () => import('./" +
              name +
              "',{with:{type:'" +
              kind +
              "',progressive:'prefer'}});",
          ),
        },
        { path: name, data },
      ],
      true,
      '^0.22.0',
    );
    const [candidate] = session.candidates();
    assert(candidate.progressiveSupport.supported, candidate.progressiveSupport.reason);
    const plan = session.prepare(candidate.id);
    const receipt = {
      uploadId: 'test',
      assetVersion: plan.assetVersion,
      objects: plan.remoteObjects.map(({ id, size, sha256 }) => ({
        id,
        size,
        sha256,
        url: 'https://example.org/' + id,
      })),
    };
    const finalize = (r, engine) =>
      session.finalize(
        { [candidate.id]: { delivery: 'progressive', planId: plan.id, receipt: r } },
        'media',
        engine,
      );
    for (const corrupt of [
      (r) => r.objects.pop(),
      (r) => r.objects.push(r.objects[0]),
      (r) => r.objects[0].size++,
      (r) => (r.objects[0].url += '?expires=1'),
      (r) => (r.objects[0].url = 'http://example.org'),
      (r) => (r.assetVersion = ''),
      (r) => (r.uploadId = ''),
    ]) {
      const bad = structuredClone(receipt);
      corrupt(bad);
      assert.throws(() => finalize(bad));
    }
    assert.throws(() => finalize(receipt, '*'), /prefix/);
    const packed = finalize(receipt);
    const reader = new api.AixReaderWasm(packed.data);
    const dir = 'META-INF/assets/progressive_assets/' + plan.assetVersion + '/';
    const desc = JSON.parse(Buffer.from(reader.read_file(dir + 'asset.json')));
    const init = reader.read_file(dir + 'init.mp4').subarray(0, desc.embedded_prefix.init_size);
    const remuxed = Buffer.concat([
      init,
      ...plan.layout.fragments.map((f) => plan.remoteObjects.find((o) => o.id === f.object).bytes),
    ]);
    assert.deepEqual(samples(remuxed), samples(data), name + ' sample mismatch');
    reader.free();
    packed.free();
    session.free();
  }
}

async function testNode(api) {
  const args = { images: images(), seed: [...randomBytes(32)] };
  const nodeImages = await contract(args, api);
  validateImages(nodeImages);
  // Non-aligned scanlines, all supported channel counts and a second
  // re-encode exercise both predictors and their inverses.
  for (const channels of [1, 2, 3, 4]) {
    const width = 67,
      height = 33;
    const data = Uint8Array.from({ length: width * height * channels }, (_, i) => i % 19);
    let bytes = png.encode({ width, height, channels, data }, { zlib: { level: 0 } });
    for (const level of [1, 3]) {
      const packed = api.pack_aix(
        [
          { path: 'app.json', data: Buffer.from('{"pages":[]}') },
          { path: 'test.png', data: bytes },
        ],
        'png-check',
        '*',
        { level },
      );
      const reader = new api.AixReaderWasm(packed.data);
      try {
        const output = reader.read_file('test.png');
        assert(output.length <= bytes.length);
        assert.deepEqual(png.decode(output).data, data);
        bytes = output;
      } finally {
        reader.free();
        packed.free();
      }
    }
  }
  media(api);
  return { args, nodeImages };
}

module.exports = async (page, cli) => {
  const api = require(path.join(path.dirname(cli), 'pkg/aix_web.js'));
  const { args, nodeImages } = await testNode(api);
  const browserImages = await page.evaluate(contract, args);
  assert.deepEqual(nodeImages, browserImages, 'Web and CLI codec outputs differ');
  console.log(
    'ok - signed manifests, images, schema drafts, components, source errors, media samples and receipts',
  );
};
module.exports.testNode = testNode;
