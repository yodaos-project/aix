import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initialize } from './api.js';
import { install } from './optional.js';
export * from './api.js';

// esbuild bundles these modules, deferring evaluation until first use.
install({
  typescript: () => require('./typescript.js'),
  media: () => require('./media.js'),
  schema: () => require('./schema.js'),
  charset: () => ({ default: require('jschardet') }),
});
// Use Node's byte-oriented SHA-256 without a per-file copy into reader memory.
// Older Node 20 releases do not expose the one-shot hash function.
const sha256 = crypto.hash
  ? (bytes) => crypto.hash('sha256', bytes, 'hex')
  : (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
initialize(new WebAssembly.Module(readFileSync(join(__dirname, 'aix_web_bg.wasm'))), sha256);
