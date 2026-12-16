# MoonBit ZIP writer for AIX

This is an archived experiment. See the [current MoonBit engine](./moonbit-engine.md) for the active build and results.

The linked Web and Node builds use one MoonBit ZIP writer for ordinary packing, source packing, optimization, the raw bindings, the incremental builder and Progressive Pack. They no longer ship the Rust `zip` writer or request a separate MoonBit Wasm file. The default builds still use Rust and need no MoonBit installation.

In this run the linked Wasm GC Web SDK was **15,984 bytes smaller** than the previous two-module SDK. Compared with the default Rust build, its npm archive grew by 36 bytes and its first-pack gzip estimate fell by 358 bytes. The first-pack request count dropped from six to four, including JS.

## Implementation

The same code in `crates/aix-pack/moonbit` runs through the native, Wasm and Wasm GC backends. MoonBit validates source and package path components, identifies cache paths and ignore files, classifies file types, chooses the compression method and writes ZIP entries, central directory and ZIP64 records. The Web and CLI builds also compile the MoonBit check progress adapter to JavaScript.

Rust supplies scoped byte access, buffers, CRC32 and raw DEFLATE. The packer still uses Rust for source collection and ignore pattern matching, encoding conversion, manifest generation, signing, Oxc, image codecs, validation, schema checks and progressive media handling. TypeScript hosts the public Web SDK, worker and CLI. This is a partial migration.

The Wasm builds disable Cargo defaults and select `moonbit-wasm`. Binaryen resolves imports in both directions at build time, then removes the internal exports. The runtime loads the regular `aix_web.js` and `aix_web_bg.wasm` pair. Every SDK in the comparison includes the same 373,909-byte reader Wasm. Its SHA-256 matches the previous round. The Ink dependency `aiui-aix` is unchanged, including its `rawzip` and `miniz_oxide` reader.

## Browser measurements

Medians in milliseconds. The previous column uses the actual [two-module Wasm GC SDK](./moonbit-wasm.md) from the earlier round, timed alongside the new builds. Rust bulk isolates the input transfer change. The hybrid uses the new MoonBit writer through C and the MoonBit JavaScript builder.

| Operation | Rust | Rust bulk | Hybrid | Previous | Linked Wasm | Linked Wasm GC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First pack, mixed | 29.790 | 26.795 | 26.900 | 28.285 | 26.945 | 26.540 |
| Pack, mixed | 1.3295 | 0.2860 | 0.2750 | 0.2675 | 0.2750 | 0.2710 |
| Pack, mixed with MP4 | 4.6160 | 1.1240 | 1.0955 | 1.0920 | 1.0865 | 1.0730 |
| Pack, 10 × 1 KiB | 0.5255 | 0.1120 | 0.1135 | 0.1130 | 0.1175 | 0.1145 |
| Pack, 100 × 1 KiB | 5.2467 | 0.9950 | 0.9150 | 0.9017 | 0.9133 | 0.8983 |
| Pack, 500 × 4 KiB | 96.790 | 8.775 | 8.665 | 8.550 | 8.640 | 8.570 |
| Check, mixed | 1.0195 | 0.0520 | 0.0490 | 0.0495 | 0.0495 | 0.0485 |
| Optimize, mixed | 0.2480 | 0.2510 | 0.2495 | 0.2535 | 0.2525 | 0.2525 |

The large warm speedup over default Rust mostly comes from transferring typed arrays in bulk. The two Wasm GC implementations differ by 0.02 ms on the largest case. First pack includes loading the SDK over loopback HTTP, Wasm compilation and the first call. The samples overlap, so the measured startup difference may vary.

| Size in bytes | Rust | Rust bulk | Hybrid | Previous | Linked Wasm | Linked Wasm GC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| npm archive | 2,442,590 | 2,443,639 | 2,440,697 | 2,458,610 | 2,443,417 | 2,442,626 |
| Unpacked SDK | 6,468,579 | 6,470,301 | 6,464,369 | 6,506,398 | 6,464,712 | 6,464,228 |
| Tooling Wasm, combined | 5,926,677 | 5,928,399 | 5,914,412 | 5,958,188 | 5,920,368 | 5,919,884 |
| First pack, JS and Wasm | 6,002,009 | 6,003,731 | 5,993,883 | 6,038,165 | 5,995,701 | 5,995,217 |
| First pack, gzip estimate | 2,253,871 | 2,254,425 | 2,251,933 | 2,269,350 | 2,253,965 | 2,253,513 |

The standalone MoonBit objects were 2,869 bytes for Wasm and 2,333 for Wasm GC before linking. Both are already included in the tooling numbers. The previous tooling figure includes both modules. Gzip estimates sum the individually compressed resources requested in a fresh context. Published archive sizes come from `npm pack`.

## CLI and native packer

The Node benchmark uses the CLI's incremental builder with progress callbacks and reads all result fields. It excludes process startup, filesystem work and terminal output. This path already transferred bytes in bulk. The CLI npm package dropped from 2,565,010 to 2,564,943 bytes.

| Input | Node Rust, ms | Node linked GC, ms | Native Rust, ms | Native MoonBit, ms |
| --- | ---: | ---: | ---: | ---: |
| 10 × 1 KiB | 0.1327 | 0.1402 | 0.1113 | 0.0907 |
| 100 × 1 KiB | 0.9447 | 0.9753 | 0.9714 | 0.7642 |
| 500 × 4 KiB | 8.8016 | 8.7448 | 7.8879 | 6.8435 |

Small CLI inputs were slightly slower. Native medians improved by 13–21%, including the effect of reusing the DEFLATE encoder. These results do not isolate language overhead.

## Verification

- The benchmark checks archive bytes and metadata on all five fixtures. It verifies every SHA-256 against the previous round. The CLI benchmark also compares progress events and archive bytes against the three text fixtures.
- The browser tests exercise raw, incremental and progressive packaging, repeated failures and ZIP64 with 65,536 empty PNGs plus app metadata. They check that the Cargo dependency tree excludes `zip` and the browser requests one tooling Wasm file.
- The reader, optimizer, CLI checker and Worker tests use the public API. The Rust ZIP writer is still the reference for the default build and native comparisons.

The 2026-12-16 run used Apple M6, macOS arm64, Chrome 159.0.8154.59, Node 26.13.1, Rust 1.100.0, wasm-pack 0.15.1, MoonBit `1.0.0-rc2+ca74ebe6d` and Binaryen 132. Browser and Node medians use 11 samples with rotating order and three warmups for initialized calls. Native medians use Criterion with 30 samples, a one-second warmup and a three-second measurement target. The [first round](./moonbit.md) describes fixture contents. See `docs/benchmarks/moonbit-linked.json`, `moonbit-linked-cli.json` and `moonbit-linked-native.json` for data.

## Reproduce

Install Rust with the wasm32-unknown-unknown target, wasm-pack and MoonBit with its JS, native, Wasm and Wasm GC core bundles. Set `MOON_HOME` to the SDK directory. The linker has a separate npm lockfile to avoid putting its JavaScript build of wasm-opt on the normal wasm-pack search path.

```sh
export PATH="$MOON_HOME/bin:$PATH"
npm --prefix crates/aix-web ci
npm --prefix crates/aix-web/moonbit ci
npm --prefix packages/cli ci
cargo test -p aiui-aix-pack -p aiui-aix-web --no-default-features --features moonbit
npm --prefix packages/cli run build:moonbit
npm --prefix packages/cli test
npm --prefix crates/aix-web run build:moonbit:wasm-gc
AIX_TEST_BROWSER_CHANNEL=chrome npm --prefix crates/aix-web run test:moonbit
```

Use `build:moonbit:wasm` for the other linked backend. The comparison also builds the C hybrid, which requires `WASI_SDK` pointing to the WASI SDK root. To add the archived two-module comparison, set `AIX_PREVIOUS_MOONBIT_DIST` to its absolute SDK directory. Omit the channel variable to use Playwright's own Chromium.

```sh
AIX_TEST_BROWSER_CHANNEL=chrome npm --prefix crates/aix-web run bench:moonbit:wasm
node packages/cli/scripts/benchmark-moonbit.js
export CRITERION_HOME="$PWD/target/moonbit-linked-bench/criterion"
cargo bench -p aiui-aix-pack --bench pack -- --warm-up-time 1 --measurement-time 3 --sample-size 30 --save-baseline rust
cargo bench -p aiui-aix-pack --no-default-features --features moonbit --bench pack -- --warm-up-time 1 --measurement-time 3 --sample-size 30 --save-baseline moonbit
```

The comparison scripts write artifacts under `target/moonbit-linked-bench/` and finish with the ordinary Rust distributions in both `dist` directories. Build the MoonBit variant again before using a `dist` directory for that variant.
