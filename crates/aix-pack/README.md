# AIX packer

The Web SDK and CLI use two MoonBit modules in this directory.

- `engine/` compiles to JavaScript. It collects sources, checks applications, prepares files, creates manifests and upload plans, remuxes MP4 samples and compacts JS/TS tokens.
- `moonbit/` compiles to linear-memory Wasm with SIMD. It validates paths, classifies files, writes ZIP and ZIP64 records, computes CRC32, compresses DEFLATE streams, filters PNG scanlines and requantizes baseline JPEG coefficients. The general JPEG codec uses `mizchi/image`.

The JS host in `../aix-web/moonbit/` provides typed arrays, Acorn, Ajv, encoding and media adapters, and the WebAssembly interface to `aiui-aix`. The CLI supplies file I/O. The former native Cargo packer API has been retired.

Run these commands from the repository root with MoonBit, wasm-pack, the Rust wasm32-unknown-unknown target and Node installed.

```bash
(cd crates/aix-pack/engine && moon test --target js --frozen --deny-warn)
(cd crates/aix-pack/moonbit && moon test --target wasm --deny-warn)
npm ci --prefix crates/aix-web
npm ci --prefix packages/cli
npm run build --prefix crates/aix-web
npm run build --prefix packages/cli
npm test --prefix packages/cli
npm exec --prefix crates/aix-web -- playwright install chromium
npm test --prefix crates/aix-web
```

See [the benchmark](../../docs/moonbit-tuned.md) for measurements and compatibility details.
