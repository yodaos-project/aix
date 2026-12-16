// Run from packages/web after npm ci. No publishing or external servers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { gzipSync } = require('node:zlib');
const { chromium } = require('playwright');

const web = path.resolve(__dirname, '..');
const root = path.resolve(web, '../..');
const out = path.join(root, 'target/moonbit-bench-tuned');
const previous =
  process.env.AIX_PREVIOUS_WEB_DIST ||
  path.join(root, 'target/moonbit-bench-optimized/moonbit/dist');
const baseline =
  process.env.AIX_RUST_WEB_DIST || path.join(root, 'target/moonbit-linked-bench/rust/dist');
// The optional Rust control changes only InputFile's typed-array transfer.
const bulk = process.env.AIX_RUST_BULK_WEB_DIST;
const sourcesByName = {
  rust: baseline,
  ...(bulk && { rustBulk: bulk }),
  ...(fs.existsSync(previous) && { previous }),
  moonbit: path.join(web, 'dist'),
};
const variants = Object.keys(sourcesByName);
const samples = 33;
const shapes = [
  [10, 1024],
  [100, 1024],
  [500, 4096],
];
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8' }).trim();

function build(name) {
  const source = sourcesByName[name];
  assert(
    fs.existsSync(path.join(source, 'index.js')),
    'Missing ' + name + ' Web SDK distribution at ' + source,
  );
  const dist = path.join(out, name, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  fs.cpSync(source, dist, { recursive: true });
}

function sizes(name) {
  const dir = path.join(out, name);
  const dist = path.join(dir, 'dist');
  const [pkg] = JSON.parse(
    run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', dir], dist),
  );
  const artifacts = { npm: { bytes: pkg.size, unpackedBytes: pkg.unpackedSize } };
  for (const subdir of ['pkg', 'pkg-reader']) {
    const file = subdir + '/aix_web_bg.wasm';
    assert(pkg.files.some((f) => f.path === file));
    const data = fs.readFileSync(path.join(dist, file));
    artifacts[subdir] = { bytes: data.length, gzipBytes: gzipSync(data).length };
  }
  return { artifacts };
}

// Measure the SDK files actually requested by a first pack. Each resource
// is compressed separately. HTTP overhead and browser caches are excluded.
function firstPackSize(name, files) {
  assert(files.includes('pkg/aix_web_bg.wasm'));
  assert.equal(files.includes('pkg-reader/aix_web_bg.wasm'), !name.startsWith('rust'));
  const result = { files: files.sort(), bytes: 0, gzipBytes: 0 };
  for (const file of files) {
    const data = fs.readFileSync(path.join(out, name, 'dist', file));
    result.bytes += data.length;
    result.gzipBytes += gzipSync(data).length;
  }
  return result;
}

// Serve only the SDK trees on loopback. COOP/COEP enable sub-ms timings.
function serve(req, res) {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cache-Control', 'no-store');
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html>');
    return;
  }
  const [, name, ...parts] = new URL(req.url, 'http://localhost').pathname.split('/');
  const dist = path.join(out, name, 'dist');
  const file = path.resolve(dist, ...parts);
  if (
    !variants.includes(name) ||
    !file.startsWith(dist + path.sep) ||
    !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
  ) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
  fs.createReadStream(file).pipe(res);
}

function mixed() {
  return [
    ['app.json', '{"pages":["home","details"],"widgets":[{"path":"card","family":"1x1"}]}'],
    ['home.ink', '<script def>{"description":"Home"}</script><page><view>Hello</view></page>'],
    [
      'details.ink',
      '<script def>{"description":"Details"}</script><page><view>{{count}}</view></page>',
    ],
    [
      'card.ink',
      '<script def>{"widget":{"family":"1x1"}}</script><widget><view>Clock</view></widget>',
    ],
    [
      'utils.js',
      Array.from(
        { length: 100 },
        (_, i) => `export function add${i}(value) { return value + ${i}; }`,
      ).join('\n'),
    ],
    ['assets/数据.bin', 'x'.repeat(16384)],
  ];
}

async function measure({ variants, samples, shapes, mixed, video, images, frames }) {
  const sdk = await Promise.all(
    variants.map((name) => import('/' + name + '/index.js').then((m) => m.AIX)),
  );
  const options = { buildId: 'bench-build', engine: '*', optimize: false };
  const encoder = new TextEncoder();
  const file = ([path, content]) => ({ path, data: encoder.encode('!' + content).subarray(1) });
  const fixtures = {
    mixed: mixed.map(file),
    media: [...mixed.map(file), { path: 'assets/video.mp4', data: Uint8Array.from(video) }],
  };
  for (const [count, size] of shapes) {
    const text = 'the quick brown fox jumps over the lazy dog '
      .repeat(Math.ceil(size / 44))
      .slice(0, size);
    // Match the CLI control: different first six bytes, same size and similar compressibility.
    for (const distinct of count === 500 ? [false, true] : [false]) {
      fixtures[count + 'x' + size + (distinct ? '-unique' : '')] = [
        ['app.json', '{"pages":[]}'],
        ...Array.from({ length: count }, (_, i) => [
          'data/file_' + i + '.txt',
          distinct ? String(i).padStart(5, '0') + ' ' + text.slice(6) : text,
        ]),
      ].map(file);
    }
  }
  function equal(a, b, label) {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('Mismatch in ' + label);
  }
  // Compression and JS printers differ. Decode both through the old reader
  // and compare the exports of the synthetic JS functions after minification.
  async function verify(original, candidate, key, edit, twoEdits = false) {
    const [a, b] = await Promise.all([sdk[0].From(original.data), sdk[0].From(candidate.data)]);
    equal(
      a.list().map((e) => e.name),
      b.list().map((e) => e.name),
      key,
    );
    for (const reader of [a, b]) {
      const manifest = JSON.parse(
        new TextDecoder().decode(reader.readFile('META-INF/aix/manifest.json')),
      );
      for (const { path, sha256, size } of manifest.entries) {
        const data = reader.readFile(path);
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
          b.toString(16).padStart(2, '0'),
        ).join('');
        if (data.length !== size || hash !== sha256)
          throw new Error('Invalid manifest entry ' + path);
      }
    }
    for (const { name } of a.list()) {
      const x = a.readFile(name),
        y = b.readFile(name);
      if (name === 'utils.js') {
        for (const bytes of [x, y]) {
          const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
          try {
            const exports = await import(url);
            for (let i = 0; i < 100; i++) equal(exports['add' + i](73), 73 + i, 'script export');
            if (edit !== undefined) equal(exports.edit, edit, 'updated export');
            if (twoEdits) equal(exports.headEdit, edit, 'second updated export');
          } finally {
            URL.revokeObjectURL(url);
          }
        }
      } else if (
        name !== 'META-INF/aix/manifest.json' &&
        (x.length !== y.length || x.some((v, i) => y[i] !== v))
      )
        throw new Error(key + ' differs at ' + name);
    }
    for (const field of ['progressiveAssets', 'warnings'])
      equal(original[field], candidate[field], key + ' ' + field);
    if (!a.list().some((e) => e.name === 'utils.js'))
      equal(original.report, candidate.report, key + ' report');
  }
  async function time(operations, iterations) {
    const results = Object.fromEntries(Object.keys(operations).map((k) => [k, []]));
    const names = Object.keys(operations);
    for (let round = -3; round < samples; round++) {
      // Rotate the first implementation each round, with three untimed rounds.
      names.push(names.shift());
      for (const name of names) {
        const start = performance.now();
        for (let j = 0; j < iterations; j++) await operations[name]();
        if (round >= 0) results[name].push((performance.now() - start) / iterations);
      }
    }
    return { iterations, results };
  }
  const result = {};
  for (const [key, files] of Object.entries(fixtures)) {
    const [rust] = sdk;
    const tasks = (fn) => Object.fromEntries(variants.map((name, i) => [name, fn(sdk[i])]));
    const pack = (api) => () => api.packFromSource(files, options);
    const original = await pack(rust)();
    const aixBytes = { rust: original.data.length };
    for (let i = 1; i < sdk.length; i++) {
      const candidate = await pack(sdk[i])();
      await verify(original, candidate, key);
      aixBytes[variants[i]] = candidate.data.length;
    }
    const iterations = files.length > 200 ? 1 : files.length > 50 ? 3 : 10;
    const stats = (result[key] = {
      inputBytes: files.reduce((n, f) => n + f.data.length, 0),
      aixBytes,
      pack: await time(tasks(pack), iterations),
    });
    if (key === 'mixed') {
      const check = (api) => () => api.checkFromSource(files);
      const report = await check(rust)();
      for (const api of sdk.slice(1)) equal(report, await check(api)(), 'check');
      if (report.diagnostics.length) throw new Error(JSON.stringify(report.diagnostics));
      stats.check = await time(tasks(check), 10);
      const optimize = (api) => () => api.optimize(original.data);
      for (const api of sdk.slice(1))
        await verify(await optimize(rust)(), await optimize(api)(), 'optimize');
      stats.optimize = await time(tasks(optimize), 10);

      // Separate incremental rebuilds from cache misses. Every script has a
      // different exported value. Prepare all inputs outside the timers.
      const sources = Array.from({ length: (samples + 3) * 10 }, (_, i) =>
        mixed.map(([name, body]) =>
          file([name, name === 'utils.js' ? body + '\nexport const edit = ' + i + ';' : body]),
        ),
      );
      const archives = [];
      for (const input of sources) archives.push((await rust.packFromSource(input, options)).data);
      function changed(fn) {
        return tasks((api) => {
          let index = 0;
          return () => fn(api, index++);
        });
      }
      result.mixedChanged = {
        pack: await time(
          changed((api, i) => api.packFromSource(sources[i], options)),
          10,
        ),
        optimize: await time(
          changed((api, i) => api.optimize(archives[i])),
          10,
        ),
      };
      // Exercise both sides of the edit, including a changed declaration
      // between two groups of unchanged functions.
      const head = [];
      const middle = [];
      const twoEdits = [];
      for (let i = 0; i < sources.length; i++) {
        twoEdits.push(
          mixed.map(([name, body]) =>
            file([
              name,
              name === 'utils.js'
                ? 'export const headEdit = ' + i + ';\n' + body + '\nexport const edit = ' + i + ';'
                : body,
            ]),
          ),
        );
        for (const [inputs, position] of [
          [head, 0],
          [middle, 50],
        ]) {
          const files = mixed.map(([name, body]) => {
            if (name !== 'utils.js') return file([name, body]);
            const lines = body.split('\n');
            lines.splice(position, 0, 'export const edit = ' + i + ';');
            return file([name, lines.join('\n')]);
          });
          inputs.push((await rust.packFromSource(files, options)).data);
        }
      }
      result.mixedHead = {
        optimize: await time(
          changed((api, i) => api.optimize(head[i])),
          10,
        ),
      };
      result.mixedMiddle = {
        optimize: await time(
          changed((api, i) => api.optimize(middle[i])),
          10,
        ),
      };
      const both = [];
      for (const input of twoEdits) both.push((await rust.packFromSource(input, options)).data);
      result.twoEdits = {
        pack: await time(
          changed((api, i) => api.packFromSource(twoEdits[i], options)),
          10,
        ),
        optimize: await time(
          changed((api, i) => api.optimize(both[i])),
          10,
        ),
      };
      for (const inputs of [archives, head, middle, both]) {
        for (const i of [0, 1, inputs.length - 1]) {
          const expected = await rust.optimize(inputs[i]);
          for (const api of sdk.slice(1)) {
            await verify(
              expected,
              await api.optimize(inputs[i]),
              'changed script',
              i,
              inputs === both,
            );
            if (inputs === both) {
              await verify(
                await rust.packFromSource(twoEdits[i], options),
                await api.packFromSource(twoEdits[i], options),
                'two edits',
                i,
                true,
              );
            }
          }
        }
      }
    }
  }
  const schema = [
    ['app.json', '{"pages":["page"]}'],
    [
      'page.json',
      JSON.stringify({
        description: 'Bench',
        schema: {
          data: {
            type: 'object',
            properties: {
              n: { type: 'integer', minimum: 1 },
              title: { type: 'string', pattern: '^[a-z]+$' },
            },
            required: ['n'],
          },
        },
      }),
    ],
    ['page.wxml', '<view />'],
  ].map(file);
  const operations = (fn) =>
    Object.fromEntries(variants.map((name, i) => [name, () => fn(sdk[i])]));
  for (const api of sdk) equal((await api.checkFromSource(schema)).diagnostics, [], 'schema check');
  result.schema = {
    check: await time(
      operations((api) => api.checkFromSource(schema)),
      5,
    ),
  };
  // Use new schema content for every check so repeated results cannot
  // conceal compilation costs. All implementations see the same sequence.
  const unique = Array.from({ length: (samples + 3) * 5 }, (_, i) => {
    const page = JSON.parse(new TextDecoder().decode(schema[1].data));
    page.schema.data.properties.n.minimum = i + 2;
    return [schema[0], file(['page.json', JSON.stringify(page)]), schema[2]];
  });
  const offsets = new Map(sdk.map((api) => [api, 0]));
  result.schemaUnique = {
    check: await time(
      operations(async (api) => {
        const i = offsets.get(api);
        offsets.set(api, i + 1);
        const report = await api.checkFromSource(unique[i]);
        if (report.diagnostics.length) throw new Error('Invalid schema result');
      }),
      5,
    ),
  };
  for (const [type, bytes] of Object.entries(images)) {
    const path = 'image.' + type;
    const files = [file(['app.json', '{"pages":[]}']), { path, data: Uint8Array.from(bytes) }];
    const original = await sdk[0].pack(files, options);
    const sizes = {};
    const encoded = {};
    for (const [i, api] of sdk.entries()) {
      const optimized = await api.optimize(original.data, { level: 2 });
      const reader = await sdk[0].From(optimized.data);
      const data = reader.readFile(path);
      const bitmap = await createImageBitmap(new Blob([data], { type: 'image/' + type }));
      equal([bitmap.width, bitmap.height], [128, 128], type);
      bitmap.close();
      if (data.length > bytes.length) throw new Error('Image grew during optimization');
      if (type === 'jpeg') encoded[variants[i]] = [...data];
      sizes[variants[i]] = optimized.data.length;
    }
    result[type] = {
      ...(type === 'jpeg' ? { encoded } : {}),
      inputBytes: original.data.length,
      aixBytes: sizes,
      optimize: await time(
        operations((api) => api.optimize(original.data, { level: 2 })),
        3,
      ),
    };
  }
  const inputs = [];
  for (const bytes of frames) {
    const files = [
      file(['app.json', '{"pages":[]}']),
      { path: 'image.jpeg', data: Uint8Array.from(bytes) },
    ];
    inputs.push((await sdk[0].pack(files, options)).data);
  }
  const frameOffsets = new Map(sdk.map((api) => [api, 0]));
  result.jpegChanged = {
    optimize: await time(
      operations((api) => {
        const i = frameOffsets.get(api);
        frameOffsets.set(api, i + 1);
        return api.optimize(inputs[i % inputs.length], { level: 2 });
      }),
      inputs.length,
    ),
  };
  return result;
}

async function main() {
  const server = http.createServer(serve);
  fs.mkdirSync(out, { recursive: true });
  const builds = {};
  for (const name of [...variants].reverse()) {
    build(name);
    builds[name] = sizes(name);
  }
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.AIX_TEST_BROWSER_CHANNEL || undefined,
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port;
    const firstPack = Object.fromEntries(variants.map((k) => [k, []]));
    for (let i = 0; i < samples; i++) {
      const index = i % variants.length;
      for (const name of [...variants.slice(index), ...variants.slice(0, index)]) {
        const page = await browser.newPage();
        const files = [];
        if (i === 0)
          page.on('request', (req) => {
            const pathname = new URL(req.url()).pathname;
            if (pathname.startsWith('/' + name + '/')) files.push(pathname.slice(name.length + 2));
          });
        await page.goto(url);
        firstPack[name].push(
          await page.evaluate(
            async ({ name, mixed }) => {
              const files = mixed.map(([path, text]) => ({
                path,
                data: new TextEncoder().encode(text),
              }));
              const start = performance.now();
              const { AIX } = await import('/' + name + '/index.js');
              await AIX.packFromSource(files, {
                buildId: 'bench-build',
                engine: '*',
                optimize: false,
              });
              return performance.now() - start;
            },
            { name, mixed: mixed() },
          ),
        );
        if (i === 0) builds[name].artifacts.firstPack = firstPackSize(name, files);
        await page.close();
      }
    }
    const page = await browser.newPage();
    await page.goto(url);
    const video = fs.readFileSync(path.join(web, 'tests/data/pattern-tone-flat.mp4'));
    const image = {
      width: 128,
      height: 128,
      data: Uint8Array.from({ length: 128 * 128 * 4 }, (_, i) =>
        i % 4 === 3 ? 255 : (i * 31 + (i >> 8)) % 256,
      ),
    };
    const jpeg = require('jpeg-js');
    const warm = await page.evaluate(measure, {
      images: {
        png: [...require('fast-png').encode(image, { zlib: { level: 0 } })],
        jpeg: [...jpeg.encode(image, 100).data],
      },
      frames: Array.from({ length: 12 }, (_, k) => [
        ...jpeg.encode(
          { ...image, data: image.data.map((v, i) => (i % 4 === 3 ? v : v + 17 * (k + 1))) },
          100,
        ).data,
      ]),
      variants,
      samples,
      shapes,
      mixed: mixed(),
      video: [...video],
    });
    // Use a single decoder and compare RGB with the pre-encoding pixels.
    warm.jpeg.psnrDb = {};
    for (const [variant, bytes] of Object.entries(warm.jpeg.encoded)) {
      const decoded = jpeg.decode(Uint8Array.from(bytes));
      let error = 0;
      for (let i = 0; i < decoded.data.length; i++)
        if (i % 4 !== 3) error += (decoded.data[i] - image.data[i]) ** 2;
      warm.jpeg.psnrDb[variant] = 10 * Math.log10((255 ** 2 * 128 * 128 * 3) / error);
    }
    delete warm.jpeg.encoded;
    const results = {
      environment: {
        head: run('git', ['rev-parse', 'HEAD'], root),
        cpu: os.cpus()[0].model,
        os: os.release(),
        arch: process.arch,
        node: process.version,
        chromium: browser.version(),
        rust: run('rustc', ['-V']),
        moon: run(require('./moon')('moonc'), ['-v']),
      },
      units: 'milliseconds per operation, bytes',
      builds,
      firstPack,
      warm,
    };
    const filename = path.join(out, 'results.json');
    fs.writeFileSync(filename, JSON.stringify(results, null, 2) + '\n');
    const median = (values) =>
      Number([...values].sort((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(4));
    const medians = (values) =>
      Object.fromEntries(Object.entries(values).map(([k, v]) => [k, median(v)]));
    const rows = { firstPack: medians(firstPack) };
    for (const [key, sample] of Object.entries(warm)) {
      for (const op of ['pack', 'check', 'optimize']) {
        if (sample[op]) rows[op + '/' + key] = medians(sample[op].results);
      }
    }
    console.table(rows);
    console.log(JSON.stringify(builds, null, 2), filename);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
