import * as mbt from 'aix-engine';
import * as core from 'aix-reader';
import { libraries } from './libraries.js';
import { writer } from './archive.js';
export { AixReaderWasm } from 'aix-reader';
let host;
export function initialize(module, sha256 = core.sha256) {
  host = { ...core, sha256, ...libraries, ...writer(module) };
  return module;
}
export class AixPackResultWasm {
  constructor(value) {
    Object.assign(this, value);
  }
  free() {
    this.data = this.report = this.progressiveAssets = this.warnings = undefined;
  }
}
function options(id, engine, optimize, agent, progress) {
  if (
    optimize != null &&
    (typeof optimize !== 'object' ||
      Array.isArray(optimize) ||
      ['json', 'png', 'jpeg'].some((k) => k in optimize && typeof optimize[k] !== 'boolean') ||
      ('level' in optimize && ![1, 2, 3].includes(optimize.level)))
  )
    throw new TypeError('Invalid optimize options');
  return {
    id,
    engine,
    agent,
    progress,
    optimize: optimize ? { json: true, jpeg: true, png: true, level: 2, ...optimize } : undefined,
  };
}
function pack(files, source, opts) {
  return new AixPackResultWasm(mbt.pack(host, files, source, opts));
}
export function pack_aix(files, id, engine, optimize, agent) {
  return pack(files, false, options(id, engine, optimize, agent));
}
export function pack_aix_from_source(files, id, engine, optimize, agent) {
  return pack(files, true, options(id, engine, optimize, agent));
}
export function pack_aix_from_source_with_progress(files, id, engine, optimize, progress, agent) {
  return pack(files, true, options(id, engine, optimize, agent, progress));
}
export function collect_aix_source(files) {
  return mbt.snapshot(host, files);
}
export function prepare_aix_check(files) {
  return mbt.check(host, files);
}
export function check_aix_from_source(files) {
  return prepare_aix_check(files).report;
}
export function optimize_aix(data, optimize) {
  return new AixPackResultWasm(
    mbt.optimize(host, data, options(undefined, undefined, optimize ?? {})),
  );
}
export function pack_aix_signed(files, id, seed, engine, optimize, agent) {
  return pack(files, false, { ...options(id, engine, optimize, agent), seed });
}
export class AixSourcePackBuilderWasm {
  files = [];
  add_file(path, data) {
    this.files.push({ path, data: Uint8Array.from(data) });
  }
  pack_from_source_with_progress(id, engine, optimize, progress, agent) {
    return pack(this.files, true, {
      ...options(id, engine, optimize, agent, progress),
      transferred: true,
    });
  }
  free() {
    this.files = undefined;
  }
}
export class ProgressivePackWasm {
  constructor(files, source, engine) {
    this.state = mbt.discover(host, structuredClone(files), source, engine);
  }
  candidates() {
    return structuredClone(this.state.candidates);
  }
  prepare(id) {
    return structuredClone(mbt.prepare(host, this.state, id));
  }
  finalize(decisions, id, engine, optimize, agent, progress) {
    return new AixPackResultWasm(
      mbt.finalize(host, this.state, decisions, options(id, engine, optimize, agent, progress)),
    );
  }
  free() {
    this.state = undefined;
  }
}
for (const klass of [AixPackResultWasm, AixSourcePackBuilderWasm, ProgressivePackWasm]) {
  if (Symbol.dispose) klass.prototype[Symbol.dispose] = klass.prototype.free;
}
