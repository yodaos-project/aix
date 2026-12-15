import * as core from './bindings.js';
import { validateLimits } from 'aix-moonbit';
export * from './bindings.js';

const create = core.AixReaderWasm.with_limits;
core.AixReaderWasm.with_limits = function (data, limits) {
  validateLimits(limits);
  return create(data, limits);
};
let ready;
export default function init(input) {
  return (ready ??= core.default(input).catch((error) => {
    ready = undefined;
    throw error;
  }));
}
