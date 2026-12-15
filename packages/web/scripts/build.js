const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const cargoPath = path.join(rootDir, '../../crates/aix/Cargo.toml');
const packagePath = path.join(rootDir, 'package.json');

// Get version from Cargo.toml
console.log('Reading version from Cargo.toml...');
const cargoContent = fs.readFileSync(cargoPath, 'utf-8');
const versionMatch = cargoContent.match(/^version\s*=\s*"([^"]+)"/m);
if (!versionMatch) {
  throw new Error('Could not find version in Cargo.toml');
}
const version = versionMatch[1];
console.log(`Detected version: ${version}`);

// Clean dist (but keep the dist directory itself because wasm-pack outputs to its subdirectory)
if (fs.existsSync(distDir)) {
  fs.rmSync(distDir, { recursive: true, force: true });
}
fs.mkdirSync(distDir, { recursive: true });

require('./build-moonbit')(distDir);

fs.copyFileSync(path.join(rootDir, 'ts/check/index.d.ts'), path.join(distDir, 'check/index.d.ts'));

// Make WASM imports relative to each emitted file in dist.
console.log('Fixing WASM import paths in SDK output...');
for (const [name, sourcePrefix, outputPrefix] of [
  ['index.js', '../dist/', './'],
  ['index.d.ts', '../dist/', './'],
  ['workers/progressive-worker.js', '../../dist/', '../'],
]) {
  const file = path.join(distDir, name);
  const content = fs
    .readFileSync(file, 'utf-8')
    .replaceAll(`${sourcePrefix}pkg/`, `${outputPrefix}pkg/`)
    .replaceAll(`${sourcePrefix}pkg-reader/`, `${outputPrefix}pkg-reader/`);
  fs.writeFileSync(file, content);
}

// Generate package.json for publishing
console.log('Generating dist/package.json...');
const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf-8'));
const publishPackageJson = {
  name: packageJson.name,
  version: version,
  description: packageJson.description || 'Ink AIX Web Library',
  type: 'module',
  main: 'index.js',
  types: 'index.d.ts',
  files: ['*'],
  dependencies: packageJson.dependencies,
  author: packageJson.author,
  license: packageJson.license,
  repository: packageJson.repository,
  publishConfig: {
    access: 'public',
    registry: 'https://registry.npmjs.com/',
  },
};
fs.writeFileSync(path.join(distDir, 'package.json'), JSON.stringify(publishPackageJson, null, 2));

// Generate jsr.json for publishing
console.log('Generating dist/jsr.json...');
const jsrJson = {
  name: packageJson.name,
  version: version,
  exports: './index.js',
};
fs.writeFileSync(path.join(distDir, 'jsr.json'), JSON.stringify(jsrJson, null, 2));

// Copy README.md to dist
console.log('Copying README.md to dist...');
const readmePath = path.join(rootDir, 'README.md');
if (fs.existsSync(readmePath)) {
  fs.copyFileSync(readmePath, path.join(distDir, 'README.md'));
}

console.log('Build completed successfully! Output is in dist/');
