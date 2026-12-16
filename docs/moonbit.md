# MoonBit packer and Web SDK experiment

This is an archived experiment. See the [current MoonBit engine](./moonbit-engine.md) for the active build and results.


The [second round](./moonbit-wasm.md) compares this hybrid with MoonBit Wasm and Wasm GC calling Rust directly.

For faster Web packing, start with bulk byte transfer. On the 500-file case it took the Rust SDK from 97.84 ms to 9.08 ms. The MoonBit hybrid took 8.64 ms. With its original Serde transfer restored, the hybrid took 95.87 ms. This puts most of the saving at the JavaScript/Wasm boundary.

The hybrid reduced the npm archive by 5,767 bytes (0.24%) and produced byte-identical `.aix` files in all five cases. The default build remains Rust.

## Browser results

Median milliseconds per operation. The first row includes module loading. The remaining rows use initialized SDKs.

| Operation | Rust | Rust bulk | MoonBit hybrid | Hybrid with Serde |
| --- | ---: | ---: | ---: | ---: |
| First pack, mixed | 32.62 | 31.20 | 31.13 | — |
| Pack, mixed | 1.294 | 0.2865 | 0.264 | 1.315 |
| Pack, mixed with MP4 | 4.794 | 1.105 | 1.0895 | 4.785 |
| Pack, 10 × 1 KiB | 0.5635 | 0.1165 | 0.113 | 0.542 |
| Pack, 100 × 1 KiB | 5.3867 | 0.9517 | 0.905 | 5.440 |
| Pack, 500 × 4 KiB | 97.835 | 9.080 | 8.640 | 95.870 |
| Check, mixed | 1.0375 | 0.0515 | 0.050 | — |
| Optimize, mixed | 0.2455 | 0.2485 | 0.247 | — |

First-pack samples overlap across implementations. The largest gains appear in repeated calls that transfer a list of input files. Optimize already accepts a single typed array and showed little change.

## Native packer

| Text case | Rust median ms | MoonBit hybrid median ms | Time saved |
| --- | ---: | ---: | ---: |
| 10 × 1 KiB | 0.1103 | 0.0859 | 22.1% |
| 100 × 1 KiB | 0.9728 | 0.6880 | 29.3% |
| 500 × 4 KiB | 7.9233 | 6.8038 | 14.1% |

## Package sizes

All sizes are in bytes. The npm tarball measures the Web SDK as delivered, including its JavaScript adapters. The generated AIX archive measures what an agent downloads.

| Artifact | Rust | Rust bulk | MoonBit hybrid |
| --- | ---: | ---: | ---: |
| Web SDK npm tarball | 2,444,482 | 2,445,248 | 2,438,715 |
| Unpacked SDK | 6,471,227 | 6,472,861 | 6,459,421 |
| Full WASM | 5,929,325 | 5,930,959 | 5,910,214 |
| Full WASM, gzip | 2,239,520 | 2,239,955 | 2,232,678 |
| Reader WASM | 373,909 | 373,909 | 373,909 |

| Input | Source bytes | Identical AIX bytes |
| --- | ---: | ---: |
| Mixed | 21,872 | 2,169 |
| Mixed with MP4 | 82,981 | 60,589 |
| 10 × 1 KiB | 10,132 | 2,370 |
| 100 × 1 KiB | 101,212 | 17,563 |
| 500 × 4 KiB | 2,024,012 | 91,873 |

## What runs in MoonBit

The default build stays on Rust. All builds use the same unmodified `aiui-aix` reader. The benchmark checks that the reader-only WASM files match byte for byte.

- **Rust** uses the default `aiui-aix-pack` ZIP writer and the usual Serde conversion of JavaScript file lists.
- **Rust bulk** changes only the Wasm input deserializer for `InputFile.data`. The optional `bulk-input` feature uses `serde_bytes` so each typed array crosses the boundary in one copy.
- **MoonBit hybrid** compiles the path and ZIP code in `crates/aix-pack/moonbit` through MoonBit's native C backend for both native and Wasm targets. MoonBit checks path components, locates the normalized source prefix and encodes ZIP local headers, central headers and ZIP64 records. Rust owns the buffers, computes CRCs and reuses a DEFLATE encoder across entries. The Web SDK compiles `crates/aix-web/moonbit` to JavaScript. It transfers typed arrays through the Wasm builder, selects the pack operation and groups check diagnostics into progress events.
- **Hybrid with Serde** calls the hybrid's raw `pack_aix_from_source` export and materializes the same result fields. This control bypasses the SDK adapter and keeps the original file transfer.

Manifest construction, signing, ignore rules, text conversion, validation, Oxc, image codecs and progressive media processing remain in Rust. The native comparison includes changes to ZIP assembly and encoder reuse. It cannot isolate the speed of the languages. The CLI keeps its existing build.

## How the measurements were taken

The 2026-12-16 run used the working tree based on `b76c8d9`, an Apple M6 on macOS arm64, Rust 1.100.0, MoonBit `1.0.0-rc2+ca74ebe6d`, WASI SDK 24, wasm-pack 0.15.1, Node 26.13.1 and Chrome 159.0.8154.59. Raw Web timings, native medians, SHA-256 hashes and sizes are in `docs/benchmarks/moonbit.json`.

Native results use the existing Criterion `pack` benchmark with 30 samples, a one-second warmup and a three-second measurement target. The text cases reuse its repeated sentence and file counts. The names indicate nominal sizes. The mixed case includes app metadata, two pages, a widget, 100 JavaScript functions and a 16 KiB binary. The media case adds the repository's flat MP4 fixture.

Browser measurements use 11 samples, rotating the execution order. Each first pack starts in a fresh context in the same browser process and includes SDK import, Wasm loading and packing over loopback HTTP with no cache or transfer compression. Browser compilation caches may be warm. Other rows use three warmup rounds and report median time per call. All pack runs use a fixed build ID and engine, with optional optimizations disabled and normal script minification enabled.

The harness compares pack output bytes and reports across all variants, then reads every entry through the Rust reader. It also compares the mixed case's direct pack, progress events, diagnostics and optimized archive. The npm sizes come from `npm pack` on a clean copy of each Web SDK distribution, including both Wasm builds, wrappers, declarations and documentation.

## Reproduce

Install the normal Rust, wasm32 and wasm-pack toolchain. Set `MOON_HOME` to the MoonBit SDK with native and JS core bundles and `WASI_SDK` to the WASI SDK root. The Wasm build uses its Clang and headers. No WASI runtime is required in the browser.

```sh
export PATH="$MOON_HOME/bin:$PATH"
cargo test -p aiui-aix-pack -p aiui-aix-web --features moonbit
cd crates/aix-web
npm ci
AIX_TEST_BROWSER_CHANNEL=chrome npm run bench:moonbit
```

Omit the channel variable to use Playwright's own Chromium. The benchmark writes the distributions, npm archives, Criterion data and `results.json` under `target/moonbit-bench/` and leaves the default Rust SDK in `crates/aix-web/dist`. For a standalone experimental build, run `npm run build:moonbit` or `npm run build -- --bulk-input` in `crates/aix-web`. The MoonBit SDK adapter expects the documented `Uint8Array` inputs. The raw Wasm entry point remains available for array inputs.
