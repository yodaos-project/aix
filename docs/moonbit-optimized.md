# MoonBit tooling performance

This page records the first optimization pass. See the [follow-up benchmark](./moonbit-review.md) for the current implementation.

The December 16, 2026 comparison uses three release builds in the same run. Lower numbers are better. Percentages compare the optimized build with each baseline. The [previous migration](./moonbit-engine.md) used MoonBit JS for compression and a Wasm GC ZIP writer. The Rust baseline is the original Wasm SDK and CLI at `b76c8d988579b587a43dbeb77dd9937a827672c4`.

The first browser pack took **25.52 ms**, down from **71.94 ms** in the previous MoonBit build. The Web and CLI npm tarballs shrank by **15.0%** and **10.5%** respectively. Two browser operations still took substantially longer than Rust. Optimizing an archive with a different script on each call took **49.5%** longer, and JPEG optimization took **51.4%** longer.

## Application performance

Timings are median milliseconds per operation over 33 samples in rotating order. Warm measurements include three unrecorded warm-up rounds. Each first-pack sample uses a fresh Chrome page over uncompressed loopback HTTP with caching disabled. It includes SDK import and the first mixed pack. Network speed and caching can change startup results.

| Browser operation | Rust Wasm | Previous MoonBit | Optimized MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Import and first mixed pack | 44.7250 | 71.9350 | 25.5200 | -64.5% | -42.9% |
| Pack mixed, same script | 1.4030 | 0.7375 | 0.2145 | -70.9% | -84.7% |
| Pack mixed, changed script | 1.5175 | 0.7755 | 0.4645 | -40.1% | -69.4% |
| Check mixed | 1.2065 | 0.1995 | 0.2025 | 1.5% | -83.2% |
| Optimize mixed, same script | 0.2770 | 0.6360 | 0.2405 | -62.2% | -13.2% |
| Optimize mixed, changed script | 0.3180 | 0.7190 | 0.4755 | -33.9% | 49.5% |
| Pack mixed with MP4 | 9.1190 | 5.4915 | 2.3560 | -57.1% | -74.2% |
| Pack 10 × 1 KiB | 0.8205 | 0.3180 | 0.1915 | -39.8% | -76.7% |
| Pack 100 × 1 KiB | 8.5517 | 2.8267 | 1.7967 | -36.4% | -79.0% |
| Pack 500 × 4 KiB | 147.1600 | 36.2800 | 19.0250 | -47.6% | -87.1% |
| Check repeated Page schema | 0.0610 | 0.1370 | 0.0200 | -85.4% | -67.2% |
| Check changing Page schema | 0.0540 | 0.1230 | 0.0230 | -81.3% | -57.4% |
| Optimize PNG | 0.7367 | 3.3617 | 0.7267 | -78.4% | -1.4% |
| Optimize JPEG | 0.9817 | 4.0883 | 1.4867 | -63.6% | 51.4% |

| Node CLI builder | Rust Wasm | Previous MoonBit | Optimized MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pack 10 × 1 KiB | 0.1669 | 0.3082 | 0.1576 | -48.9% | -5.6% |
| Pack 100 × 1 KiB | 1.6608 | 3.1406 | 1.4346 | -54.3% | -13.6% |
| Pack 500 × 4 KiB | 17.5389 | 47.0294 | 17.6660 | -62.4% | 0.7% |

| Node CLI builder, main thread CPU | Rust Wasm | Previous MoonBit | Optimized MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pack 10 × 1 KiB | 0.1672 | 0.3083 | 0.1579 | -48.8% | -5.6% |
| Pack 100 × 1 KiB | 1.4173 | 2.7393 | 1.3443 | -50.9% | -5.2% |
| Pack 500 × 4 KiB | 13.4410 | 33.5990 | 14.4770 | -56.9% | 7.7% |

The machine was under variable background load. The first two tables show elapsed time. The third uses Node’s `process.threadCpuUsage()` for the synchronous builder, excluding time waiting to be scheduled and CPU used on other threads. Small timing differences should be treated as inconclusive. All recorded samples are included.

For 500 files the middle 50% of elapsed CLI samples ranged from 14.65 to 19.04 ms for Rust and from 15.33 to 21.78 ms for optimized MoonBit. Their wall-clock medians were within 1% of each other. The optimized builder used 7.7% more main-thread CPU time at the median. The 1.4% lead over Rust on PNG and the 1.5% regression from the previous MoonBit build on mixed checks are also small compared with the timing variation.

The Node tests run the in-memory incremental builder with progress enabled and result extraction. They exclude command startup, filesystem work and terminal output. The Rust Web API used serde input conversion. The CLI already used bulk byte transfers. The browser gains therefore include a change in input transfer. See the [bulk transfer controls](./moonbit-linked.md).

The mixed fixture has two Pages, a Widget, a binary asset and 100 JavaScript exports. A separate variant adds an ordinary MP4 file without remuxing. The changed-script runs vary an exported integer on every operation. Both optimizers receive the same Rust-produced archives. The changing-schema run varies the minimum of an integer field each time. Repeated checks use the same small schema. The mixed check has no schema. Text inputs repeat an English sentence and include an additional app.json. The image tests use 128 × 128 pixels and optimization level 2.

## Distribution sizes

| Artifact in bytes | Rust Wasm | Previous MoonBit | Optimized MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Web npm tarball | 2,442,590 | 688,064 | 585,055 | -15.0% | -76.0% |
| Web unpacked | 6,468,579 | 2,186,531 | 1,710,173 | -21.8% | -73.6% |
| CLI npm tarball | 2,565,035 | 995,816 | 890,880 | -10.5% | -65.3% |
| CLI unpacked | 7,132,677 | 3,305,955 | 2,822,412 | -14.6% | -60.4% |
| Reader Wasm | 373,909 | 460,357 | 460,357 | 0.0% | 23.1% |
| Tooling Wasm | 5,926,677 | 2,333 | 124,575 | 5239.7% | -97.9% |
| Web Wasm total | 6,300,586 | 462,690 | 584,932 | 26.4% | -90.7% |
| First mixed pack, JS and Wasm | 6,002,009 | 2,141,946 | 841,236 | -60.7% | -86.0% |
| First mixed pack, gzip estimate | 2,253,871 | 676,744 | 326,784 | -51.7% | -85.5% |

npm sizes come from packing clean distributions. All CLI variants use the same npm metadata and exclude external runtime dependencies. The first-pack estimate sums separate gzip streams for the JS and Wasm files actually requested. The tooling Wasm grew because it now includes compression, CRC32, JPEG and PNG processing. The reader Wasm stayed unchanged from the previous MoonBit build.

## Generated AIX sizes

| Archive in bytes | Rust Wasm | Previous MoonBit | Optimized MoonBit | vs previous | vs Rust |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mixed | 2,169 | 2,094 | 2,119 | 1.2% | -2.3% |
| Mixed with MP4 | 60,589 | 60,515 | 60,540 | 0.0% | -0.1% |
| 10 × 1 KiB | 2,362 | 2,344 | 2,344 | 0.0% | -0.8% |
| 100 × 1 KiB | 17,463 | 17,268 | 17,268 | 0.0% | -1.1% |
| 500 × 4 KiB | 91,868 | 90,401 | 90,401 | 0.0% | -1.6% |
| Optimized PNG | 1,828 | 1,794 | 1,794 | 0.0% | -1.9% |
| Optimized JPEG | 13,493 | 13,476 | 13,518 | 0.3% | 0.2% |

The CLI benchmark compares the complete text archives and reports with the previous MoonBit output. The Web benchmark reads archives with the original reader, checks manifest sizes and SHA-256, compares non-script payloads and executes all 100 JS exports. Separate tests cover signatures, ZIP64, PNG pixel equality, JPEG dimensions, malformed inputs and media sample parity. JPEG byte size alone does not establish equal visual quality.

## Implementation and trade-offs

- MoonBit compiles the ZIP writer, slicing-by-16 CRC32, DEFLATE, PNG filters and [mizchi/image](https://github.com/mizchi/image-mbt) JPEG codec into a single linear-memory Wasm module with SIMD. Node uses its built-in SHA-256 implementation directly on byte arrays. The browser uses the same reader crypto exports as before. The Ink dependency `aiui-aix` is unchanged.
- Babel has been removed. Acorn and its TypeScript plugin supply syntax and source positions. MoonBit prints compact source from token spans. [evol-minifier](https://github.com/moonbit-community/evol) 0.3.5 accepted the static and dynamic media import examples, but rejected the type annotation in `export const count: number = 1 + 2;`. Its public minification API does not expose the source locations required for permission checks and import rewriting.
- The async SDK loads optional TypeScript, media, legacy encoding and schema adapters when needed. A first miss restarts callback-free in-memory work after loading the adapter. Raw bindings, staged sessions and operations with progress callbacks load the full set before running. The first-pack fixture uses no progress callback.
- Repeated builds can reuse at most 16 small import-free scripts by exact path and content. Schema checks retain at most 128 successful results by serialized schema, including draft and local references. Simple structural schemas still go through Ajv meta-schema validation and Unicode pattern checks. More complex schemas, including references, also go through compilation.

## Reproduction

The test host used Apple M6, macOS arm64, Chrome 159.0.8154.59, Node v26.13.1, rustc 1.100.0 (0ef1bc386 2026-11-09) and MoonBit v1.0.0-rc2+ca74ebe6d (2026-12-04). The raw samples are in `docs/benchmarks/moonbit-optimized.json` and `docs/benchmarks/moonbit-optimized-cli.json` in the repository.

This run saved its distributions under `target/moonbit-bench-optimized/`. The [current benchmark](./moonbit-review.md#reproduction) compares those distributions with the new build and the Rust baseline.
