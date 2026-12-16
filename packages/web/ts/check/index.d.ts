import type { CheckEngine, CheckOptions, CheckReport } from './types.js';
export type { CheckDiagnostic, CheckOptions, CheckProgressEvent, CheckReport, CheckResult } from './types.js';

/** The MoonBit check adapter is shared by the Web SDK and CLI. */
export declare function checkSource(
  files: { path: string; data: Uint8Array }[],
  engine: CheckEngine,
  options?: CheckOptions,
): CheckReport;
