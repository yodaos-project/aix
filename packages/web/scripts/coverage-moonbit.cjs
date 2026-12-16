const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const moon = require('./moon')('moon');

const root = path.resolve(__dirname, '../../..');
const modules = path.join(root, 'modules');
const work = path.join(root, 'target/moonbit/coverage');
const workspace = path.join(work, 'modules');
const output = path.join(root, 'coverage/moonbit');
const env = path.isAbsolute(moon)
  ? { ...process.env, MOON_HOME: path.dirname(path.dirname(moon)) }
  : process.env;

function run(args, capture = false) {
  return execFileSync(moon, args, {
    cwd: workspace,
    env,
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
  });
}

const targets = [
  ['js', 'engine', 'web'],
  ['wasm', 'pack', 'pack/checksum', 'pack/jpeg'],
];

function build() {
  // Stage the workspace so the coverage exports never enter the published SDK.
  fs.rmSync(work, { recursive: true, force: true });
  fs.cpSync(modules, workspace, {
    recursive: true,
    filter: (file) => !['_build', '.mooncakes'].includes(path.basename(file)),
  });
  for (const [target, ...packages] of targets) {
    run([
      'test',
      ...packages,
      '--target',
      target,
      '--enable-coverage',
      '--deny-warn',
      ...(target === 'wasm' ? ['--frozen'] : []),
    ]);
  }
  // Foreign libraries have no main() to flush counters. Expose the same
  // runtime hook that MoonBit's test runner calls when a test ends.
  const artifacts = {};
  for (const [target, ...packages] of targets) {
    const libs = packages.filter((name) => !name.includes('/'));
    for (const lib of libs) {
      fs.appendFileSync(
        path.join(workspace, lib, 'moon.pkg'),
        '\nimport { "moonbitlang/core/coverage", }\n',
      );
      fs.writeFileSync(
        path.join(workspace, lib, 'dump_coverage.mbt'),
        '///|\n#export_name("dumpCoverage")\npub fn dump_coverage() -> Unit { @coverage.end() }\n',
      );
    }
    // Keep the test runner's original source map for both runs. The SDK
    // build has an extra generated file which must not count towards coverage.
    const log = run(
      [
        'build',
        ...libs,
        '--target',
        target,
        '--enable-coverage',
        '--deny-warn',
        '--output-json',
        '--frozen',
        '--target-dir',
        path.join(work, 'build'),
      ],
      true,
    );
    for (const line of log.trim().split(/\r?\n/)) {
      const item = JSON.parse(line);
      if (item.$message_type === 'artifact') artifacts[item.package] = item.path;
    }
  }

  const reader = path.join(work, 'reader');
  require('./build-core')(reader, 'nodejs');
  fs.copyFileSync(artifacts['aix/pack'], path.join(work, 'aix_web_bg.wasm'));
  const bindings = path.resolve(__dirname, '../bindings');
  buildSync({
    absWorkingDir: bindings,
    stdin: {
      resolveDir: bindings,
      contents: `
        export * from './node.js';
        export { dumpCoverage as dumpEngine } from 'aix-engine';
        export * as web from 'aix-moonbit';
        export { install, use } from './optional.js';
        export { dumpWasm, withZipFields } from '../tests/moonbit/wasm.js';
      `,
    },
    alias: {
      'aix-engine': artifacts['aix/engine'],
      'aix-moonbit': artifacts['aix/web'],
      'aix-reader': './reader/aix_web.js',
    },
    external: ['./reader/aix_web.js'],
    inject: [path.resolve(__dirname, '../tests/moonbit/wasm.js')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: path.join(work, 'api.cjs'),
  });
}

async function main() {
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(output, { recursive: true });
  build();
  const api = require(path.join(work, 'api.cjs'));
  await require('../tests/moonbit/run.cjs')(api);
  // Each JS bundle and the linear-memory Wasm instance have separate counters.
  for (const [name, dump] of Object.entries({
    engine: api.dumpEngine,
    web: api.web.dumpCoverage,
    pack: api.dumpWasm,
  })) {
    const lines = [];
    const log = console.log;
    try {
      console.log = (line) => lines.push(line);
      dump();
    } finally {
      console.log = log;
    }
    const trace = lines.join('\n');
    assert(trace.includes('"aix/' + name + '$'), 'Missing coverage for ' + name);
    fs.writeFileSync(
      path.join(workspace, '_build', 'moonbit_coverage_' + name + '.txt'),
      trace + '\n',
    );
  }
  run(['coverage', 'report', '-f', 'coveralls', '-o', path.join(output, 'coverage.json')]);
  run(['coverage', 'report', '-f', 'html', '-o', path.join(output, 'html')]);
  require('./report-moonbit-coverage.cjs')(modules, output);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
