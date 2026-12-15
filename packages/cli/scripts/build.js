const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
// Linked source maps let c8 report the original TypeScript, including code run
// in CLI subprocesses and the check Worker. Release builds keep their size.
const sourceMapFlag = process.argv.includes('--coverage') ? ' --sourcemap' : '';

async function main() {
  if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
  fs.mkdirSync(distDir, { recursive: true });

  require('../../../crates/aix-web/scripts/build-moonbit')(distDir, 'nodejs');

  // The WASM wrapper is intentionally NOT bundled: cli.ts loads it through a
  // dynamic require so its __dirname stays correct. Runtime-only node_modules
  // dependencies stay external as well.
  execSync(
    'npx esbuild src/bin.ts --bundle --platform=node --format=cjs --target=node20 --outfile=dist/cli.js --banner:js="#!/usr/bin/env node"' +
      sourceMapFlag,
    { cwd: rootDir, stdio: 'inherit' },
  );
  execSync(
    'npx esbuild src/cli.ts --bundle --platform=node --format=cjs --target=node20 --outfile=dist/cli-main.js --external:ignore --external:ws' +
      sourceMapFlag,
    { cwd: rootDir, stdio: 'inherit' },
  );
  execSync(
    'npx esbuild src/commands/check-worker.ts --bundle --platform=node --format=cjs --target=node20 --outfile=dist/check-worker.js' +
      sourceMapFlag,
    { cwd: rootDir, stdio: 'inherit' },
  );

  fs.chmodSync(path.join(distDir, 'cli.js'), 0o755);

  execSync('npx tsc --noEmit', { cwd: rootDir, stdio: 'inherit' });

  console.log('Build completed. Output in dist/');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
