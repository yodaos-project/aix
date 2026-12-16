import { install, Needed } from './optional.js';
import reader, { initSync as initReaderSync } from 'aix-reader';
import { initialize } from './api.js';
import { loadPacker } from './pack-wasm.js';
export * from './api.js';
let ready;
export default function init(input) {
  return (ready ??= Promise.all([reader(), loadPacker(input)])
    .then(([, module]) => initialize(module))
    .catch((error) => {
      ready = undefined;
      throw error;
    }));
}

// A synchronous caller must supply both modules if the reader isn't initialized.
export function initSync({ module, readerModule }) {
  initReaderSync({ module: readerModule });
  const wasm = initialize(
    module instanceof WebAssembly.Module ? module : new WebAssembly.Module(module),
  );
  ready = Promise.resolve(wasm);
  return wasm;
}

const loaders = {
  typescript: () => import('./typescript.js'),
  media: () => import('./media.js'),
  schema: () => import('./schema.js'),
  charset: () => import('jschardet'),
};

// Only callback-free in-memory calls may restart after a dependency miss.
// Progress callbacks, workers and raw synchronous callers use the full entry.
export async function run(operation) {
  for (;;) {
    try {
      return operation();
    } catch (error) {
      if (!(error instanceof Needed)) throw error;
      const module = await loaders[error.key]();
      install({ [error.key]: () => module });
    }
  }
}
