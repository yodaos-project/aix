# AIX benchmark after the compatibility fixes

On December 16, 2026, loading the SDK and packing a mixed project took **29.36 ms with the original Rust Wasm SDK and 15.475 ms with the updated PR**. The first pack requested 85.8% fewer uncompressed JS and Wasm bytes. The update also reduced the time to optimize an archive after two JS edits from 0.333 to 0.202 ms relative to the previous PR.

## Builds and method

- Original Rust uses the saved release at `b76c8d9`. Rust bulk is the [input transfer control](./moonbit-linked.md) from the same baseline. It uses `serde_bytes` for typed arrays. The CLI already uses a byte-oriented builder.
- Previous PR uses saved release bundles from `5522a0b`. Updated PR uses `109d332`. All builds ran together on Apple M6, Chrome 159 and Node 26. These measurements include differences in dependencies, host APIs, algorithms, caching and JS/Wasm boundaries. They cannot isolate compiler performance.
- Each timing is the median of 33 samples with rotating order. Warm tests include three untimed rounds. First pack includes the SDK import and packing on a fresh page over uncompressed loopback HTTP with caching disabled. Network and cache conditions affect these timings. CLI timing covers the in-memory builder with progress and output extraction, excluding process startup and file I/O.
- Both 500-file cases include app metadata and 500 text files of 4 KiB each. The distinct case replaces the first six bytes with a unique prefix. File contents remain similarly compressible. Within one archive the MoonBit ZIP writer can reuse DEFLATE output and CRC after comparing all bytes.
- The mixed case includes two Pages, one Widget, a binary and 100 exported JS functions. Its check has no Page schema. The separate schema case changes a minimum on every call. One-edit inputs change a trailing declaration. Two-edit inputs change exported integers at both ends. The optimized archive inputs come from Rust. The runner checks extracted data, manifest hashes and JS exports outside the timers.

## Performance

| Median time (ms) | Original Rust | Rust bulk | Previous PR | Updated PR | vs original Rust | vs previous PR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Web load + first pack | 29.3600 | 26.3650 | 15.4000 | 15.4750 | -47.3% | +0.5% |
| Web warm pack | 1.1270 | 0.2500 | 0.1790 | 0.1745 | -84.5% | -2.5% |
| Web project check | 0.9505 | 0.0475 | 0.1530 | 0.1540 | -83.8% | +0.7% |
| Web optimize after one JS edit | 0.2425 | 0.2410 | 0.2015 | 0.1985 | -18.1% | -1.5% |
| Web pack after two JS edits | 1.1150 | 0.2395 | 0.3165 | 0.1730 | -84.5% | -45.3% |
| Web optimize after two JS edits | 0.2410 | 0.2415 | 0.3330 | 0.2020 | -16.2% | -39.3% |
| Web check changing Page schema | 0.0350 | 0.0260 | 0.0120 | 0.0130 | -62.9% | +8.3% |
| Web optimize PNG | 0.4333 | 0.4367 | 0.4233 | 0.4233 | -2.3% | 0.0% |
| Web optimize JPEG | 0.5550 | 0.5517 | 0.3367 | 0.3300 | -40.5% | -2.0% |
| Web optimize 12 rotating JPEGs | 0.6500 | 0.6454 | 0.4217 | 0.4167 | -35.9% | -1.2% |
| Web pack 500 identical files | 91.2950 | 8.6450 | 5.4050 | 5.3400 | -94.2% | -1.2% |
| Web pack 500 distinct files | 91.1550 | 9.3050 | 12.1600 | 12.0550 | -86.8% | -0.9% |
| CLI pack 500 identical files | 8.8903 | — | 1.9787 | 1.9705 | -77.8% | -0.4% |
| CLI pack 500 distinct files | 9.5166 | — | 8.7336 | 8.7613 | -7.9% | +0.3% |

Changing the Rust input transfer alone brought warm packing down from 1.127 to 0.250 ms, accounting for about 92% of the observed time saving in this workload. Rust bulk was faster than the updated PR on mixed checks and distinct-file Web packing. Node uses native crypto for SHA-256. Schema checks use Ajv. The new minifier compacts Acorn tokens and does less rewriting than Oxc.

The incremental path validates up to eight independent edits with stable boundaries before committing any change. A single declaration can change length. Changes that cannot be proven independent trigger a full parse. The prior PR supported one changed declaration. Small differences such as the change in cold startup between the two PR builds may reflect measurement noise.

## Package sizes

| Size (bytes) | Original Rust | Rust bulk | Previous PR | Updated PR | vs original Rust | vs previous PR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Web npm tarball | 2,442,590 | 2,443,639 | 589,035 | 590,672 | -75.8% | +0.3% |
| Web unpacked | 6,468,579 | 6,470,301 | 1,721,134 | 1,729,768 | -73.3% | +0.5% |
| CLI npm tarball | 2,565,020 | — | 894,901 | 895,894 | -65.1% | +0.1% |
| CLI unpacked | 7,132,649 | — | 2,833,356 | 2,842,050 | -60.2% | +0.3% |
| Reader Wasm | 373,909 | 373,909 | 460,357 | 460,357 | +23.1% | 0.0% |
| Tooling Wasm | 5,926,677 | 5,928,399 | 132,942 | 132,942 | -97.8% | 0.0% |
| Web Wasm total | 6,300,586 | 6,302,308 | 593,299 | 593,299 | -90.6% | 0.0% |
| First pack JS + Wasm | 6,002,009 | 6,003,731 | 852,197 | 852,588 | -85.8% | +0.0% |
| First pack gzip estimate | 2,253,871 | 2,254,425 | 330,690 | 330,855 | -85.3% | +0.0% |

The Rust reader includes generated bindings. The MoonBit engine and SDK adapter compile to JavaScript. The ZIP and image module compiles to Wasm. The SDK loads schema, TypeScript, media and encoding providers on demand. npm sizes use clean release distributions and common CLI package metadata. The gzip estimate sums per-resource compressed sizes.

## Generated archives

| Generated archive (bytes) | Original Rust | Rust bulk | Previous PR | Updated PR | vs original Rust | vs previous PR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Mixed project | 2,169 | 2,169 | 2,119 | 2,119 | -2.3% | 0.0% |
| 500 identical files | 91,868 | 91,868 | 90,401 | 90,401 | -1.6% | 0.0% |
| 500 distinct files | 114,742 | 114,742 | 113,046 | 113,046 | -1.5% | 0.0% |
| Optimized PNG | 1,828 | 1,828 | 1,794 | 1,794 | -1.9% | 0.0% |
| Optimized JPEG | 13,493 | 13,493 | 13,671 | 13,671 | +1.3% | 0.0% |

The JPEG fixture's RGB PSNR was 28.10 dB for Rust and 28.04 dB for the updated PR. Requantization trades some size and quality for lower processing time on this input. See the [earlier image compatibility checks](./moonbit-tuned.md) for additional fixtures.

## Reproduction

Use saved release directories for the older builds. To prepare the optional Rust bulk Web control from `b76c8d9`, annotate `InputFile.data` in the historical packer with `#[serde(with = "serde_bytes")]` and rebuild the Web SDK. Copy each distribution to a separate directory before switching versions. Run the following from the updated repository with the [build tools](./wasm.md) installed.

```bash
export AIX_RUST_WEB_DIST=/path/to/rust/web/dist
export AIX_RUST_CLI_DIST=/path/to/rust/cli/dist
export AIX_RUST_BULK_WEB_DIST=/path/to/rust-bulk/web/dist
export AIX_PREVIOUS_WEB_DIST=/path/to/previous/web/dist
export AIX_PREVIOUS_CLI_DIST=/path/to/previous/cli/dist
export AIX_TEST_BROWSER_CHANNEL=chrome
npm ci --prefix packages/web
npm ci --prefix packages/cli
npm run build --prefix packages/web
npm run build --prefix packages/cli
npm run bench:moonbit --prefix packages/web
npm run bench:moonbit --prefix packages/cli
```

Review the raw samples in `docs/benchmarks/moonbit-review.json` and `docs/benchmarks/moonbit-review-cli.json`. New runs write under `target/moonbit-bench-tuned/`.
