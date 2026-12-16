// Injected only in the test bundle. The instrumented packer imports
// spectest.print_char for @coverage.end(). Keep its normal JS host callbacks.
let packer;
let output = '';
let fields;
class CoverageInstance extends globalThis.WebAssembly.Instance {
  constructor(module, { aix }) {
    super(module, {
      aix: { ...aix, aix_host_field: (key) => fields?.[key] ?? aix.aix_host_field(key) },
      spectest: {
        print_char: (code) => {
          output += String.fromCharCode(code);
        },
      },
    });
    packer = this.exports;
  }
}
export { CoverageInstance as 'WebAssembly.Instance' };
export function dumpWasm() {
  packer.dumpCoverage();
  console.log(output.trimEnd());
}

// Exercise ZIP64 and size guards without constructing a multi-GiB buffer.
export function withZipFields(overrides, run) {
  fields = overrides;
  try {
    return run();
  } finally {
    fields = undefined;
  }
}
