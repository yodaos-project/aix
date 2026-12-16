const { execFileSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../../..');
const web = path.resolve(__dirname, '../bindings');

function compile(names, backend, target) {
  const out = path.join(root, 'target/moonbit', target, 'modules');
  const moon = require('./moon')('moon');
  const cwd = path.join(root, 'modules');
  // The compiler and registry must use the same SDK even when MOON_HOME
  // is unset and the checkout supplies its own toolchain.
  const env = path.isAbsolute(moon)
    ? { ...process.env, MOON_HOME: path.dirname(path.dirname(moon)) }
    : process.env;
  const args = [
    'build',
    ...names,
    '--target',
    backend,
    '--release',
    '--deny-warn',
    '--target-dir',
    out,
    '--output-json',
  ];
  const build = () => execFileSync(moon, args, { cwd, env, encoding: 'utf8' });
  let log;
  try {
    log = build();
  } catch (error) {
    if (!/resolve registry dependency|moon update/.test(String(error.stderr))) throw error;
    execFileSync(moon, ['update'], { cwd, env, stdio: 'inherit' });
    log = build();
  }
  const artifacts = log
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  return names.map((name) => {
    const artifact = artifacts.find(
      (item) => item.$message_type === 'artifact' && item.package === 'aix/' + name,
    );
    if (!artifact) throw new Error('Missing MoonBit artifact for aix/' + name);
    return artifact.path;
  });
}

module.exports = function buildMoonBit(dist, target = 'web') {
  const browser = target === 'web';
  const pkg = path.join(dist, 'pkg');
  const reader = browser ? '../pkg-reader/aix_web.js' : './reader/aix_web.js';
  const dest = path.dirname(path.resolve(pkg, reader));
  fs.mkdirSync(pkg, { recursive: true });
  require('./build-core')(dest, target);
  fs.renameSync(path.join(dest, 'aix_web.js'), path.join(dest, 'bindings.js'));
  const [wasm] = compile(['pack'], 'wasm', target);
  execFileSync(
    require('./moon')('moon-wasm-opt'),
    [
      wasm,
      '-O3',
      '--enable-simd',
      '--enable-bulk-memory',
      '--enable-sign-ext',
      '--enable-nontrapping-float-to-int',
      '--enable-multivalue',
      '-o',
      path.join(pkg, 'aix_web_bg.wasm'),
    ],
    { stdio: 'inherit' },
  );
  const [engine, adapter] = compile(['engine', 'web'], 'js', target);
  const alias = { 'aix-engine': engine, 'aix-moonbit': adapter };
  const bundle = (input, outfile) => {
    const split = browser && input === 'browser.js';
    buildSync({
      absWorkingDir: web,
      ...(split
        ? {
            entryPoints: { aix_web: input, sdk: 'sdk.js' },
            outdir: pkg,
            splitting: true,
          }
        : { entryPoints: [input], outfile }),
      bundle: true,
      alias,
      external: ['./bindings.js', 'aix-reader', './pack-wasm.js'],
      platform: browser ? 'browser' : 'node',
      format: browser ? 'esm' : 'cjs',
      target: 'es2022',
      define: {
        'process.env.NODE_ENV': '"production"',
      },
      minify: true,
      legalComments: 'eof',
    });
  };
  bundle('reader.js', path.join(dest, 'aix_web.js'));
  bundle(browser ? 'browser.js' : 'node.js', path.join(pkg, 'aix_web.js'));
  for (const name of fs.readdirSync(pkg)) {
    if (!name.endsWith('.js')) continue;
    const file = path.join(pkg, name);
    const source = fs.readFileSync(file, 'utf8');
    if (source.includes('"aix-reader"'))
      fs.writeFileSync(file, source.replaceAll('"aix-reader"', JSON.stringify(reader)));
  }
  if (browser) {
    // Vite can miss import.meta.url inside the minified MoonBit engine.
    fs.copyFileSync(path.join(web, 'pack-wasm.js'), path.join(pkg, 'pack-wasm.js'));
    fs.copyFileSync(path.join(web, 'api.d.ts'), path.join(pkg, 'aix_web.d.ts'));
    fs.writeFileSync(
      path.join(pkg, 'sdk.d.ts'),
      "export { default } from './aix_web.js';\nexport * from './aix_web.js';\nexport declare function run<T>(operation: () => T): Promise<T>;\n",
    );
  }
  if (browser)
    execFileSync('npm', ['run', 'build:ts'], { cwd: path.resolve(web, '..'), stdio: 'inherit' });
  bundle('check.js', path.join(dist, browser ? 'check/index.js' : 'pkg/check.cjs'));
};
