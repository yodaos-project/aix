# Calling Rust from MoonBit Wasm

This is an archived experiment. See the [current MoonBit engine](./moonbit-engine.md) for the active build and results.


Direct Wasm imports work for the AIX Web SDK. For 500 text files, packing took 8.41 ms with MoonBit Wasm GC, 8.59 ms with Rust bulk transfer and 93.245 ms with the default Rust SDK. Bulk transfer accounts for most of the improvement. All five builds produced byte-identical AIX files on all five fixtures.

**For a smaller SDK, keep the existing build.** The GC backend cuts the MoonBit binary by 65.7% compared with the plain Wasm backend. The complete GC package still adds 14,837 bytes (0.61%) to the default Rust npm archive. The previous hybrid was the smallest build in this run.

## Browser results

Median milliseconds per call. The first row includes module loading. Other rows use initialized SDKs. The hybrid uses MoonBit's C and JavaScript backends. The last two columns use direct Wasm imports.

| Operation | Rust | Rust bulk | Hybrid | Wasm | Wasm GC |
| --- | ---: | ---: | ---: | ---: | ---: |
| First pack, mixed | 28.905 | 27.290 | 28.580 | 27.760 | 27.200 |
| Pack, mixed | 1.2045 | 0.2640 | 0.2595 | 0.2555 | 0.2505 |
| Pack, mixed with MP4 | 4.4230 | 1.0745 | 1.0645 | 1.0685 | 1.0390 |
| Pack, 10 × 1 KiB | 0.5140 | 0.1110 | 0.1075 | 0.1095 | 0.1095 |
| Pack, 100 × 1 KiB | 5.0917 | 0.8983 | 0.8800 | 0.8750 | 0.8750 |
| Pack, 500 × 4 KiB | 93.245 | 8.590 | 8.370 | 8.460 | 8.410 |
| Check, mixed | 1.0095 | 0.0490 | 0.0490 | 0.0465 | 0.0450 |
| Optimize, mixed | 0.2420 | 0.2470 | 0.2435 | 0.2505 | 0.2410 |

The 500-file case took 8.51 ms when calling the Rust ZIP writer in the GC build directly. That is within 0.10 ms of the MoonBit path. The comparison includes encoder reuse, the ABI and different entry points. It cannot isolate the cost of either language. First-pack sample ranges overlap. The measurements give little reason to choose one backend for startup speed.

## Package and loading sizes

All values are bytes. The npm archive includes the reader, tooling, wrappers, declarations and documentation. The first-pack rows sum the actual JS and Wasm files requested by the browser. The gzip estimate compresses each file separately and excludes HTTP headers.

| Artifact | Rust | Rust bulk | Hybrid | Wasm | Wasm GC |
| --- | ---: | ---: | ---: | ---: | ---: |
| npm archive | 2,443,773 | 2,444,194 | 2,438,617 | 2,459,962 | 2,458,610 |
| Unpacked SDK | 6,469,652 | 6,471,949 | 6,461,279 | 6,509,167 | 6,506,398 |
| Main tooling Wasm | 5,927,750 | 5,930,047 | 5,912,072 | 5,956,744 | 5,956,744 |
| Separate MoonBit Wasm | — | — | — | 4,213 | 1,444 |
| Separate MoonBit Wasm, gzip | — | — | — | 2,345 | 857 |
| Reader Wasm | 373,909 | 373,909 | 373,909 | 373,909 | 373,909 |
| First pack, JS and Wasm | 6,003,082 | 6,005,379 | 5,991,543 | 6,040,934 | 6,038,165 |
| First pack, gzip estimate | 2,254,743 | 2,254,974 | 2,249,662 | 2,270,838 | 2,269,350 |

The main Rust tooling binary grows by 28,994 bytes relative to the default. It retains the existing ZIP writer for compatibility and adds the staged archive path and its exports. Oxc, image codecs, schema validation and media processing remain in that binary. The 2,769 bytes saved by changing the MoonBit backend reduce the npm archive by only 1,352 bytes. Reducing the main Rust module would have more impact on download size.

| Fixture | Input bytes | AIX bytes in every build |
| --- | ---: | ---: |
| Mixed | 21,872 | 2,169 |
| Mixed with MP4 | 82,981 | 60,589 |
| 10 × 1 KiB | 10,132 | 2,370 |
| 100 × 1 KiB | 101,212 | 17,563 |
| 500 × 4 KiB | 2,024,012 | 91,873 |

The five archive SHA-256 hashes also match the first experiment. The SDK baselines were rebuilt for this round after refactoring the shared archive preparation code. Use the values from the same round for comparisons.

## Where the work runs

Both experimental builds compile the same MoonBit source to a separate `pkg/aix_pack.wasm`. The SDK starts the Rust and MoonBit downloads together on the first tooling call. The loader instantiates MoonBit with eight function imports bound to the actual exports of `pkg/aix_web_bg.wasm`. The build verifies the imports. The browser tests exercise the linked signatures and retry a failed module fetch.

- **MoonBit** drives the entry loop for ordinary `pack`, `packFromSource` and `optimize` calls. It writes the ZIP local headers, central directory fields and end records, including ZIP64 entry counts.
- **Rust** owns the files, compression state, ZIP buffers and result. Each operation gets a separate job handle. The two modules exchange references at the start and end of the call, then use integers for each entry. File payloads stay in Rust throughout ZIP assembly. The SDK still transfers input and output bytes between JavaScript and Rust.
- **Checks** pass through MoonBit to the Rust checker. TypeScript groups diagnostics. The direct builds use the same bulk input conversion as the Rust bulk control. Both keep the Rust APIs for raw users, progressive sessions and workers.
- **Reader-only use** still loads only the reader Wasm. The benchmark checks that its bytes match across all five builds. The two direct builds also link byte-identical Rust tooling modules.

This is a Web SDK experiment. The default SDK, CLI and `aiui-aix` reader stay on Rust. There is no native performance row for this Web-only link.

## Method and reproduction

The fixtures and fixed build ID match the [first experiment](./moonbit.md). Times are medians of 11 rounds with rotating order. First pack includes SDK import, compilation, initialization and packing in a fresh browser context over loopback HTTP. The server disables caching and sends uncompressed files. The browser process is shared, so compilation caches may be warm. The other rows use three warmup rounds and report time per operation.

The harness compares complete archive bytes and result metadata on every fixture, then reads every entry. On the mixed fixture it also checks the lower-level pack API, progress events, diagnostics and optimization results. The raw data includes an extra control called `wasmRustZip`. This calls the original Rust ZIP writer in the same binary loaded by the Wasm GC build, using the same bulk conversion and materializing all result fields.

For a standalone direct build, use the normal Rust and wasm-pack toolchain, Node with the selected Wasm features, and MoonBit with its Wasm core bundles. The Wasm GC package requires a browser with Wasm GC support. The two targets are built separately. Each SDK ships one MoonBit binary.

```sh
export PATH="$MOON_HOME/bin:$PATH"
cd crates/aix-web
npm ci
npm run build:moonbit:wasm
npm run build:moonbit:wasm-gc
```

The five-way comparison also builds the previous hybrid, which needs the MoonBit native and JavaScript core bundles and `WASI_SDK` set to the WASI SDK root. Run the following from `crates/aix-web`. Omit the channel variable to use Playwright Chromium.

```sh
AIX_TEST_BROWSER_CHANNEL=chrome npm run bench:moonbit:wasm
```

The command writes the SDK distributions, npm archives and `results.json` to `target/moonbit-wasm-bench/` and restores the default Rust build in `crates/aix-web/dist`. Run `npm test` after a standalone build to check that variant. The browser tests also require the built npm CLI.

This run used the 2026-12-16 working tree based on `b76c8d9`, Apple M6, macOS arm64, Chrome 159.0.8154.59, Node 26.13.1, Rust 1.100.0, wasm-pack 0.15.1, MoonBit `1.0.0-rc2+ca74ebe6d` and WASI SDK 24 for the hybrid. See `docs/benchmarks/moonbit-wasm.json` for individual samples, requested filenames, SHA-256 hashes and sizes.
