# AIX MoonBit workspace

[moon.work](moon.work) groups the three MoonBit modules that the Web SDK and CLI share.

- [`aix/engine`](engine) compiles to JavaScript. It collects sources, checks applications, prepares files, creates manifests and upload plans, remuxes MP4 samples and compacts JS/TS tokens.
- [`aix/pack`](pack) compiles to linear-memory Wasm with SIMD. It validates paths, classifies files, writes ZIP and ZIP64 records, computes CRC32, compresses DEFLATE streams, filters PNG scanlines and requantizes baseline JPEG coefficients. The general JPEG codec uses `mizchi/image`.
- [`aix/web`](web) compiles to JavaScript. It validates reader limits and translates checker results into progress events.

The JS host in [packages/web/bindings](../packages/web/bindings) provides typed arrays, Acorn, Ajv, encoding and media adapters, and the WebAssembly interface to `aiui-aix`. The CLI supplies file I/O. The former native Cargo packer API has been retired.

Run these commands from the repository root with MoonBit, wasm-pack, the Rust wasm32-unknown-unknown target and Node installed.

```bash
(cd modules && moon update && moon test engine web --target js --deny-warn)
(cd modules && moon test pack pack/checksum pack/jpeg --target wasm --frozen --deny-warn)
npm ci --prefix packages/web
npm ci --prefix packages/cli
npm run build --prefix packages/web
npm run build --prefix packages/cli
npm test --prefix packages/cli
npm exec --prefix packages/web -- playwright install chromium
npm test --prefix packages/web
```

See [the benchmark](../docs/moonbit-review.md) for measurements and compatibility details.
