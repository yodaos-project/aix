// Loads the MoonBit engine and aiui-aix reader. The wrapper is intentionally loaded via a
// dynamic require (never bundled) so its internal __dirname resolves the
// sibling .wasm file, which esbuild would otherwise relocate.
import path from 'node:path';
import type { CheckEngine, CheckOptions, CheckReport } from '../../../crates/aix-web/ts/check/types';

export type { CheckDiagnostic, CheckOptions, CheckProgressEvent, CheckReport, CheckResult } from '../../../crates/aix-web/ts/check/types';

type WasmEngine = CheckEngine & {
  collect_aix_source: (files: AixInputFile[]) => { path: string; data: number[] }[];
  AixReaderWasm: new (data: Uint8Array) => AixReaderInstance;
  AixSourcePackBuilderWasm?: new () => AixSourcePackBuilderInstance;
  pack_aix: (
    files: AixInputFile[],
    buildId: string,
    engine: string | undefined,
    optimize: unknown,
    agentId?: string,
  ) => AixPackResult;
  pack_aix_from_source: (
    files: AixInputFile[],
    buildId: string,
    engine: string | undefined,
    optimize: unknown,
    agentId?: string,
  ) => AixPackResult;
  pack_aix_from_source_with_progress?: (
    files: AixInputFile[],
    buildId: string,
    engine: string | undefined,
    optimize: unknown,
    progress: (event: PackProgressEvent) => void,
    agentId?: string,
  ) => AixPackResult;
  optimize_aix: (data: Uint8Array, options: unknown) => AixPackResult;
};

export type AixInputFile = { path: string; data: Uint8Array };

type SourceChecker = { checkSource(files: AixInputFile[], engine: CheckEngine, options?: CheckOptions): CheckReport };

export function loadSourceChecker(): SourceChecker {
  return require(path.join(__dirname, 'pkg', 'check.cjs')) as SourceChecker;
}

export type AixEntry = { name: string; size: number; compressed_size: number };

export type AixReaderInstance = {
  list: () => AixEntry[];
  read_file: (name: string) => Uint8Array;
  get_version: () => string | undefined;
  get_agent_id: () => string | undefined;
  get_title: () => string | undefined;
  get_permissions: () => string[];
  supports_engine: (version: string) => boolean;
  get_pages: () => unknown[];
  get_widgets: (locale?: string) => unknown[];
  get_tools: () => unknown[];
};

export type AixSourcePackBuilderInstance = {
  add_file: (path: string, data: Uint8Array) => void;
  pack_from_source_with_progress: (
    buildId: string,
    engine: string | undefined,
    optimize: unknown,
    progress: (event: PackProgressEvent) => void,
    agentId?: string,
  ) => AixPackResult;
};

type FileOptimizeReport = {
  path: string;
  status: 'optimized' | 'unchanged' | 'skipped';
  original_size: number;
  output_size: number;
  saved_bytes: number;
  converted_to_utf8: boolean;
};

export type OptimizeReport = {
  files: FileOptimizeReport[];
  original_size: number;
  output_size: number;
  saved_bytes: number;
};

export type AixPackResult = { data: Uint8Array; report: OptimizeReport; warnings: string[] };
export type PackProgressEvent =
  | { type: 'transferring_files_to_wasm' }
  | { type: 'collecting_source_inputs' }
  | { type: 'resolving_engine' }
  | { type: 'preparing_files' }
  | { type: 'file_finished'; report: OptimizeReport['files'][number] }
  | { type: 'finalizing_archive' };

let cached: WasmEngine | undefined;

export function loadEngine(): WasmEngine {
  if (cached) {
    return cached;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  cached = require(path.join(__dirname, 'pkg', 'aix_web.js')) as WasmEngine;
  return cached;
}
