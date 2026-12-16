# AGENTS.md

AIX is an executable package format for AI agents. The Rust reader and MoonBit tools share the same archive and manifest conventions.

## Workspace layout

| Directory | Package | Role |
|---|---|---|
| `crates/aix` | `aiui-aix` | Rust reader, crypto, page analysis and tool derivation. Ink depends on this crate. |
| `modules/engine` | `aix/engine` | MoonBit JS engine for collection, packing, checking, optimization and progressive assets. |
| `modules/pack` | `aix/pack` | MoonBit Wasm for paths, ZIP, compression, CRC and images. |
| `modules/web` | `aix/web` | MoonBit JS adapters for the reader and checker. |
| `packages/web` | `@yodaos-pkg/aix` | Web SDK, JS bindings, shared build scripts and SDK integration tests. |
| `packages/cli` | `@yodaos-pkg/aix-cli` | npm CLI. Install with `npm install -g @yodaos-pkg/aix-cli`. |
| `docs` | VitePress | Specification, CLI, packages and Play. |

Use the Cargo package name with `-p`. Keep the Rust, MoonBit and npm versions synchronized as described in RELEASING.md.

## Development commands

Install MoonBit, Node, wasm-pack and the Rust target via `rustup target add wasm32-unknown-unknown`. The MoonBit workspace manifest is `modules/moon.work`.

```bash
cargo test -p aiui-aix
cargo check -p aiui-aix --features wasm --target wasm32-unknown-unknown
cargo check -p aiui-aix --no-default-features
cargo clippy --workspace --all-targets -- -D warnings
(cd modules && moon update && moon test engine web --target js --deny-warn)
(cd modules && moon test pack pack/checksum pack/jpeg --target wasm --frozen --deny-warn)
npm ci --prefix packages/web
npm ci --prefix packages/cli
npm run test:coverage --prefix packages/cli
npm run build --prefix packages/web
(cd packages/web && npx playwright install chromium && npm test)
```

## SDK and CLI builds

- Both builds use `packages/web/scripts/build-moonbit.js` and dependencies installed in `packages/web`. The reader ABI is generated in a staging copy under `target/`. Keep Ink's library and features stable.
- `packages/web/scripts/build.js` reads the version from `crates/aix/Cargo.toml`. Rebuild generated outputs. Publish the Web SDK from `packages/web/dist/` with both `pkg-reader/` and `pkg/` including every lazy JS chunk. Keep paired JS and Wasm assets adjacent.
- `npm run build --prefix packages/cli` produces the small bin entry, command bundle and check Worker. Keep the small entry separate so progress is visible before loading command dependencies. Keep the dynamic wrapper in `dist/pkg/` next to the Wasm and the `reader/` subdirectory.
- The docs use a file dependency on `packages/web`. Run `cd docs && npm ci && npm run dev`. Both dev and build must build the Web SDK first for Play. Set `BASE_PATH` to override the default `/aix`.

## Core crate constraints (`crates/aix`)

- File `src/lib.rs` is `#![no_std]` unless feature `std` is enabled (default). New code must compile with `no-default-features`. Use `alloc` types and the inline `hashbrown`/`std` imports pattern already present — never add `std::` imports at the top level.
- Features: `std` (default) and `wasm` (adds wasm-bindgen console warnings). The staged reader enables the `wasm` feature.
- Reader (`AixReader`) pulls zip with `rawzip` + `miniz_oxide`, then **re-verifies CRC + size** per entry. Error strings are asserted in tests — don't loosen them casually.

### Signature / manifest invariants (do not weaken)

`crates/aix/src/crypto/mod.rs` and `verify_signature` in `lib.rs` enforce:
- `manifest.entries` must be **strictly increasing by byte order** and must exclude `META-INF/aix/*` paths; every non-directory, non-metadata zip entry must be present in the manifest.
- `manifest.version` must equal the `VERSION` entry; `key_id` must match the trusted key.
- `calculate_package_id` hashes (len + path + size + len + sha256) with a specific byte layout — changing it invalidates existing signed packages.
- Signing context/domain prefix is `AIX-SIGNATURE\0`.

## Page / tool derivation

- Layout analysis (`PageAnalyzer` in `analyzer.rs`) infers width/height from inline styles + `.wxml`/`.wcss` and defaults to `480×168` (`PageConstraint::default()`). Height **stacks**, width takes the **max** across root nodes.
- `.ink` single-file components are parsed by `xml::parse_sfc` (raw-text blocks); multi-file pages use `xml::parse_xml`.
- `get_tools()` returns OpenAI-style tools with `_current` or `_blank`. Page targets may use `_inline` as an alias for `_current`. A valid `entryPagePath` or an explicit page target enables a `_blank` default page. With neither configured, only a first page without parameters gets `_blank`.

## CLI behavior

- `aix pack <INPUT_DIR>` auto-generates a UUID v4 as the build id / `VERSION`; rejects input named `VERSION`. The npm CLI lives in `packages/cli`.
- Packing validates all `.json`; converts non-UTF-8 `.json`/`.js`/`.ink` (UTF-16/GB18030/detected) to UTF-8; binary PNG/JPEG may be compressed per `--opt-level` (1-3).
- `.aixignore` uses `.gitignore` syntax and is honored when packing (rule file itself is excluded). There is no `.aixignore` in this repo — README examples referencing a `fixtures/` directory are **stale** (no `fixtures/` exists).

## Crate publishing order

Publish `aiui-aix` using the manual `.github/workflows/publish-crates.yml` workflow with `dry_run: true` first. The npm CLI has its own manual `.github/workflows/publish-npm-cli.yml` workflow (requires `NPM_TOKEN`).

## Conventions

- Keep top-level repository docs in English. Terminology: **AI agents** (not "AI applications"), **Play** (not "Package Lab"), **Specification** (not "Format").
- Native tests are inline `#[cfg(test)]` modules that construct zip fixtures in memory via `zip::ZipWriter` — there is no external test-fixture directory.
- Rust: run `cargo fmt --all` before opening a PR; prefer structured errors over panics.
