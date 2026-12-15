export class AixPackResultWasm {
  private constructor();
  free(): void;
  [Symbol.dispose](): void;
  readonly data: Uint8Array;
  readonly progressiveAssets: any;
  readonly report: any;
  readonly warnings: any;
}

export { AixReaderWasm } from '../pkg-reader/aix_web.js';

export class AixSourcePackBuilderWasm {
  free(): void;
  [Symbol.dispose](): void;
  add_file(path: string, data: Uint8Array): void;
  constructor();
  pack_from_source_with_progress(
    build_id: string,
    engine: string | null | undefined,
    optimize_options: any,
    progress: Function,
    agent_id?: string | null,
  ): AixPackResultWasm;
}

/**
 * Uploads are performed outside this session. Only validated receipts and
 * choices cross back into the MoonBit packer.
 */
export class ProgressivePackWasm {
  free(): void;
  [Symbol.dispose](): void;
  candidates(): any;
  finalize(
    decisions: any,
    build_id: string,
    engine: string | null | undefined,
    optimize_options: any,
    agent_id?: string | null,
    progress?: Function | null,
  ): AixPackResultWasm;
  constructor(files: any, from_source: boolean, engine?: string | null);
  prepare(id: string): any;
}

/**
 * Check source files using the same collection rules as the pack command.
 */
export function check_aix_from_source(files: any): any;

/**
 * Collect a pre-optimization source snapshot using the packer's shared rules.
 */
export function collect_aix_source(files: any): any;

export function optimize_aix(data: Uint8Array, options: any): AixPackResultWasm;

export function pack_aix(
  files: any,
  build_id: string,
  engine: string | null | undefined,
  optimize_options: any,
  agent_id?: string | null,
): AixPackResultWasm;

export function pack_aix_from_source(
  files: any,
  build_id: string,
  engine: string | null | undefined,
  optimize_options: any,
  agent_id?: string | null,
): AixPackResultWasm;

export function pack_aix_from_source_with_progress(
  files: any,
  build_id: string,
  engine: string | null | undefined,
  optimize_options: any,
  progress: Function,
  agent_id?: string | null,
): AixPackResultWasm;

/**
 * Check source files and return diagnostics with executed check coverage.
 */
export function prepare_aix_check(files: any): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export default function init(input?: InitInput): Promise<WebAssembly.Module>;

export function pack_aix_signed(
  files: any,
  id: string,
  seed: Uint8Array,
  engine?: string,
  optimize?: any,
  agent?: string,
): AixPackResultWasm;
export function initSync(input: {
  module: WebAssembly.Module | BufferSource;
  readerModule: WebAssembly.Module | BufferSource;
}): WebAssembly.Module;
