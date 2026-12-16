// Usage: node packages/cli/scripts/benchmark-moonbit.js
// Measures the CLI's normal in-memory source builder with progress enabled.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const cli = path.resolve(__dirname, '..');
const root = path.resolve(cli, '../..');
const out = path.join(root, 'target/moonbit-bench-tuned/cli');
const previous =
  process.env.AIX_PREVIOUS_CLI_DIST ||
  path.join(root, 'target/moonbit-bench-optimized/cli/moonbit/dist');
const variants = fs.existsSync(previous) ? ['rust', 'previous', 'moonbit'] : ['rust', 'moonbit'];
const baseline =
  process.env.AIX_RUST_CLI_DIST || path.join(root, 'target/moonbit-linked-bench/cli/rust/dist');
const builds = {},
  engines = {};
const samples = 33;
for (const name of variants) {
  const dir = path.join(out, name);
  fs.mkdirSync(dir, { recursive: true });
  const dist = path.join(dir, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  const source =
    name === 'rust' ? baseline : name === 'previous' ? previous : path.join(cli, 'dist');
  assert(
    !fs.readdirSync(source).some((file) => /^test-.*\.cjs$/.test(file)),
    'Rebuild the release CLI after running unit tests, which generate local test bundles',
  );
  fs.cpSync(source, dist, { recursive: true });
  for (const f of ['package.json', 'README.md', 'README.zh-CN.md', 'LICENSE']) {
    if (fs.existsSync(path.join(cli, f))) fs.copyFileSync(path.join(cli, f), path.join(dir, f));
  }
  const [pkg] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--ignore-scripts'], { cwd: dir, encoding: 'utf8' }),
  );
  builds[name] = {
    npmBytes: pkg.size,
    unpackedBytes: pkg.unpackedSize,
    wasmBytes: pkg.files.filter((f) => f.path.endsWith('.wasm')).reduce((n, f) => n + f.size, 0),
  };
  engines[name] = require(path.join(dist, 'pkg/aix_web.js'));
}

function pack(engine, files, events) {
  const builder = new engine.AixSourcePackBuilderWasm();
  try {
    for (const { path, data } of files) builder.add_file(path, data);
    const output = builder.pack_from_source_with_progress('bench-build', '*', null, (event) =>
      events?.push(event),
    );
    try {
      return {
        data: output.data,
        report: output.report,
        warnings: output.warnings,
        assets: output.progressiveAssets,
      };
    } finally {
      output.free();
    }
  } finally {
    builder.free();
  }
}

const warm = {};
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(samples / 2)];
for (const [count, size, iterations, unique] of [
  [10, 1024, 10],
  [100, 1024, 3],
  [500, 4096, 1],
  [500, 4096, 1, true],
]) {
  const key = count + 'x' + size + (unique ? '-unique' : '');
  const text = 'the quick brown fox jumps over the lazy dog '
    .repeat(Math.ceil(size / 44))
    .slice(0, size);
  const files = [
    { path: 'app.json', data: Buffer.from('{"pages":[]}') },
    ...Array.from({ length: count }, (_, i) => ({
      path: 'data/file_' + i + '.txt',
      data: Buffer.from(unique ? String(i).padStart(5, '0') + ' ' + text.slice(6) : text),
    })),
  ];
  const [a, b] = [[], []];
  const original = pack(engines.rust, files, a);
  const candidate = pack(engines.moonbit, files, b);
  const read = (data) => new engines.rust.AixReaderWasm(data);
  const x = read(original.data),
    y = read(candidate.data);
  try {
    assert.deepEqual(
      x.list().map((e) => e.name),
      y.list().map((e) => e.name),
    );
    for (const e of x.list()) assert.deepEqual(x.read_file(e.name), y.read_file(e.name));
  } finally {
    x.free();
    y.free();
  }
  assert.deepEqual(a, b);
  assert.deepEqual(original.report, candidate.report);
  const aixBytes = { rust: original.data.length, moonbit: candidate.data.length };
  if (engines.previous) {
    const before = pack(engines.previous, files);
    assert.deepEqual(before, candidate, 'Text archive or report changed');
    aixBytes.previous = before.data.length;
  }
  const results = Object.fromEntries(variants.map((name) => [name, []]));
  const threadCpu = process.threadCpuUsage
    ? Object.fromEntries(variants.map((name) => [name, []]))
    : undefined;
  const order = Object.keys(engines);
  for (let i = -3; i < samples; i++) {
    order.push(order.shift());
    for (const name of order) {
      const cpuStart = process.threadCpuUsage?.();
      const start = performance.now();
      for (let j = 0; j < iterations; j++) pack(engines[name], files);
      if (i >= 0) results[name].push((performance.now() - start) / iterations);
      if (threadCpu && i >= 0) {
        const { user, system } = process.threadCpuUsage(cpuStart);
        threadCpu[name].push((user + system) / (iterations * 1000));
      }
    }
  }
  warm[key] = { iterations, aixBytes, results, threadCpu };
  console.log(key, Object.fromEntries(variants.map((name) => [name, median(results[name])])));
}
console.log(builds);
fs.writeFileSync(
  path.join(out, 'results.json'),
  JSON.stringify(
    {
      node: process.version,
      units: 'milliseconds per operation, bytes',
      builds,
      warm,
    },
    null,
    2,
  ) + '\n',
);
