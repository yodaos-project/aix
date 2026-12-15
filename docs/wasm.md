# Reader and tooling WASM loading

The Web SDK loads `pkg-reader/` for `AIX.From()` and reader methods. The
`aiui-aix` package supplies reading, metadata, XML parsing and crypto. The
build creates a temporary copy with wasm-bindgen exports under `target/`.
Ink keeps its original crate and feature set.

Packing, optimization and checking also load `pkg/`. This includes the
MoonBit JS engine, Acorn and one MoonBit linear-memory Wasm module with
SIMD for compression, image codecs and ZIP records. Deploy all generated
JS chunks alongside the Wasm module. The SDK loads TypeScript, media,
legacy encoding and schema modules when needed. The raw entry point,
progress callbacks and staged sessions load all adapters up front.
Concurrent requests reuse initialization and can retry failed loads.
Self-host the complete distribution, including `pkg-reader/bindings.js`.
The Node CLI keeps its reader in `dist/pkg/reader/`.

See the [MoonBit optimization benchmark](./moonbit-tuned.md) for end-to-end
sizes, cold loads, warm timings and compatibility changes.

## Build from source

Install MoonBit, wasm-pack and Node.js 22+ before running the build.

```bash
rustup target add wasm32-unknown-unknown
cargo check -p aiui-aix --features wasm --target wasm32-unknown-unknown
npm ci --prefix crates/aix-web
npm run build --prefix crates/aix-web
```

## Historical Rust reader split

The following measurements describe the earlier Rust implementation.


Measured on 2026-10-25 on an Apple M2, macOS arm64, Node 25.6.1 and Chrome
156.0.8078.47. The monolithic baseline was built from `a838f8459ee3fc38ad6f08841afb79681bd98bd1`
before changing the Rust dependency/build structure. The split measurements use
the proposed implementation based on that revision; the raw reports' `revision`
records that base commit, since the candidate was measured before committing.

Both runs used seven fresh browser contexts per operation, one browser process,
a loopback HTTP server with `Cache-Control: no-store`, and uncompressed responses.
Browser/engine compilation caches may be warm. This measures local load/init and
operation costs, not cold device startup or deployed network latency. Gzip sizes
are computed separately and were not the HTTP transfer encoding.

| Metric | Monolithic baseline | Split |
| --- | ---: | ---: |
| WASM needed for reading, bytes | 5,514,021 | 355,365 |
| Same WASM, gzip bytes | 2,024,032 | 170,947 |
| Compatibility/tooling WASM, bytes | 5,514,021 | 5,510,789 |
| SDK import, reader scenario median ms | 4.80 | 4.70 |
| First `AIX.From`, median ms | 12.10 | 2.90 |
| Warm reader operation, median ms | 0.0735 | 0.0730 |
| First source check, median ms | 39.80 | 41.30 |
| Warm source check, median ms | 1.89 | 1.91 |
| First source pack, median ms | 30.60 | 32.10 |
| Warm source pack, median ms | 2.38 | 2.37 |

Reader WASM size falls by 93.6% raw and 91.6% gzip in this build. Warm operations
remain similar. First check/pack calls move module loading to that call and were
slightly slower in this run; no general speedup is claimed for those operations.

The fixture contains six source files (22,010 bytes) and produces a 2,252-byte
archive. Warm reading runs `resolveMetadata`, `getWidgets`, and `readFile` as
one operation, averaged over 200 iterations per context. Check/pack use ten warm
iterations; pack keeps default JS minification with `optimize: false`.
Raw samples and artifact sizes are tracked in `docs/benchmarks/wasm-monolithic.json`
and `docs/benchmarks/wasm-split.json`.

To repeat after building the npm CLI and Web SDK:

```bash
cd crates/aix-web
AIX_TEST_BROWSER_CHANNEL=chrome node scripts/benchmark-wasm.js /tmp/aix-wasm-measurement.json
```

Omit `AIX_TEST_BROWSER_CHANNEL` to use Playwright's installed Chromium. Set
`AIX_WEB_DIST` to benchmark another built distribution, or `AIX_BENCH_SAMPLES`
to change the sample count. Timings are evidence, not CI thresholds.

## Verification

The browser suite checks the reader dependency tree and WASM exports, blocks all
tooling requests while exercising the reader, and tests a failed tooling WASM
load followed by concurrent check/pack retry. It then verifies that the original
reader still returns the native metadata contract. Existing browser, Web Worker,
CLI, raw-WASM, resource-limit, and metadata parity tests retain their coverage.

## Previous experiments

The [linked MoonBit writer](./moonbit-linked.md) used a single tooling Wasm for browser, Worker and CLI packaging. The [first experiment](./moonbit.md) and the [two-module comparison](./moonbit-wasm.md) document the earlier designs.
