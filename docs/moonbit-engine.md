# MoonBit engine benchmark

This page records the first full migration. See the [optimized engine benchmark](./moonbit-review.md) for the current release build.

The Web SDK archive shrank **71.8%** and the CLI archive shrank **61.2%**. A warm browser packed 500 files in **22.55 ms**, down from **89.03 ms**. The CLI took **19.79 ms**, up from **8.91 ms**. A fresh browser page also took longer to complete the first pack.

## What changed

The single Cargo workspace member is `aiui-aix`. Ink still uses its original source and features. The build stages a copy under `target/moonbit` and generates wasm-bindgen exports for the reader, XML, engine range, identity and cryptographic operations. Reader-only Wasm grew 23.1% with those exports.

The packer, checker, optimizer, progressive asset pipeline and Web adapters use MoonBit. Most of the code compiles to JavaScript. Path classification and ZIP/ZIP64 records compile to Wasm GC. The SDK and CLI bundle their host dependencies.

| Responsibility | Implementation |
| --- | --- |
| Source collection, normalization, progress, manifests, signing flow | MoonBit, with `ignore` and `jschardet` for glob matching and encoding detection |
| JS/TS scripts and Ink blocks | Babel parser and generator, `aiui-aix` SFC spans, MoonBit diagnostics and permission rules |
| Page schemas | MoonBit checks structure and maps errors to source locations. Ajv validates schemas and resolves local references. |
| Images | MoonBit selects compression levels, filters PNG scanlines, compresses IDAT and compares sizes. `fast-png` decodes PNG and `jpeg-js` handles JPEG. |
| Progressive assets | MP4Box extracts sample tables and initialization data. MoonBit constructs fragment timelines, remuxes encoded samples, checks receipts and emits package metadata. |
| Archive | MoonBit CRC32, DEFLATE and ZIP writer. The Rust reader uses `rawzip` and `miniz_oxide`. |

The former `aiui-aix-pack` and `aiui-aix-web` Cargo APIs have been retired. Use the Web SDK or Node CLI for packaging. The browser's raw synchronous initializer takes both modules as `initSync({module, readerModule})`. See [Wasm loading](./wasm.md) for deployment details.

## Distribution sizes

All sizes are bytes. npm figures come from `npm pack`, including the JavaScript dependencies bundled into the distribution. External CLI runtime dependencies are excluded from both tarballs. Both CLI variants use the same package metadata and documentation.

| Artifact | Rust baseline | MoonBit tooling |
| --- | ---: | ---: |
| Web npm tarball | 2,442,590 | 688,064 |
| Web unpacked | 6,468,579 | 2,186,531 |
| CLI npm tarball | 2,565,035 | 995,816 |
| CLI unpacked | 7,132,677 | 3,305,955 |
| Reader Wasm | 373,909 | 460,357 |
| Tooling Wasm | 5,926,677 | 2,333 |
| Web Wasm total | 6,300,586 | 462,690 |
| First browser pack, JS and Wasm | 6,002,009 | 2,141,946 |
| First browser pack, gzip estimate | 2,253,871 | 676,744 |

The previous full Wasm included reader functionality. The new tooling shares the reader module and loads more JavaScript. The first-pack gzip estimate sums separate gzip streams for all files requested in a fresh page. The browser timings use uncompressed loopback responses.

## Performance

Median milliseconds per operation. The warmed Web SDK uses `packFromSource`. The Node measurement uses the CLI's in-memory incremental builder with a progress callback. It excludes process startup and disk I/O.

| Workload | Rust baseline | MoonBit tooling |
| --- | ---: | ---: |
| Browser import and first mixed pack | 31.180 | 51.470 |
| Browser mixed pack | 1.136 | 0.677 |
| Browser mixed check | 0.911 | 0.168 |
| Browser mixed optimize | 0.243 | 0.498 |
| Browser mixed pack with an MP4 file | 4.293 | 2.672 |
| Browser pack 10 × 1 KiB | 0.528 | 0.205 |
| Browser pack 100 × 1 KiB | 4.882 | 1.710 |
| Browser pack 500 × 4 KiB | 89.025 | 22.545 |
| Browser check with one Page schema | 0.042 | 0.090 |
| Browser optimize PNG | 0.433 | 1.498 |
| Browser optimize JPEG | 0.598 | 2.347 |
| CLI pack 10 × 1 KiB | 0.129 | 0.221 |
| CLI pack 100 × 1 KiB | 0.964 | 1.574 |
| CLI pack 500 × 4 KiB | 8.909 | 19.794 |

The old browser API transferred byte arrays through serde. The CLI builder already used bulk transfer. The browser speedup includes changes to input transfer. These figures measure the complete API and cannot isolate compiler performance. The [earlier linked experiment](./moonbit-linked.md) compared transfer paths separately.

## Generated AIX sizes

| Fixture | Rust baseline (bytes) | MoonBit tooling (bytes) |
| --- | ---: | ---: |
| Mixed | 2,169 | 2,094 |
| Mixed with MP4 | 60,589 | 60,515 |
| 10 × 1 KiB | 2,362 | 2,344 |
| 100 × 1 KiB | 17,463 | 17,268 |
| 500 × 4 KiB | 91,868 | 90,401 |
| PNG after optimization | 1,828 | 1,794 |
| JPEG after optimization | 13,493 | 13,476 |

The text samples repeat the same English sentence and include a separate app.json. The mixed fixture includes two Pages, one Widget, 100 JS exports and a binary asset. Its media variant adds the flat MP4 as an ordinary file. The image fixtures are 128 × 128 and use optimization level 2. JPEG size alone does not measure perceptual quality.

Compression streams and minified scripts can differ. Both archives are read through the baseline reader. The benchmark checks manifest entry sizes and SHA-256, compares the non-script payloads and executes all 100 synthetic exports. Additional tests verify Ed25519 signatures, ZIP64, PNG pixels, media samples and timestamps, upload receipts and offline playback in Ink Web 0.22.0.

## Original test environment

The 2026-12-16 run used Apple M6, macOS arm64, Chrome 159.0.8154.59, Node 26.13.1, Rust 1.100.0 and MoonBit 1.0.0-rc2+ca74ebe6d. Each workload uses 11 samples in rotating order. Warm operations have three additional warm-up rounds. The first-pack case uses a fresh page per sample. The raw measurements are in `docs/benchmarks/moonbit-engine.json` and `docs/benchmarks/moonbit-engine-cli.json`.

The original run saved its distributions under `target/moonbit-bench-final/`. The [current benchmark instructions](./moonbit-review.md#reproduction) explain how to use saved distributions as a baseline.
