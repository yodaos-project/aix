# Contributing to AIX

Thanks for contributing to AIX.

AIX is an executable package format for AI agents. The Rust reader and MoonBit tooling serve the following packages.

- `crates/aix`: core Rust library
- `modules`: MoonBit packer, optimizer and checker
- `packages/web`: WASM and TypeScript package
- `packages/cli`: npm-published CLI (`@yodaos-pkg/aix-cli`)
- `docs`: the VitePress documentation site

## Before You Start

Make sure your local environment includes:

- Rust stable
- the `wasm32-unknown-unknown` target
- `wasm-pack`
- MoonBit with `moon` on PATH or `MOON_HOME` set
- Node.js 22+ and npm

Recommended setup:

```bash
rustup toolchain install stable
rustup default stable
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
node --version
npm --version
```

## Repository Layout

```text
.
├── crates/
│   └── aix/
├── modules/
│   ├── moon.work
│   ├── engine/
│   ├── pack/
│   └── web/
├── packages/
│   ├── cli/
│   └── web/
├── docs/
├── .github/workflows/
├── Cargo.toml
└── CONTRIBUTING.md
```

The workspace is intentionally split by surface area:

- `aix` owns the package model and analysis logic
- [MoonBit modules](modules) implement packaging, checks, codecs and the shared SDK adapters
- `packages/web` contains the JavaScript bindings, TypeScript SDK, build scripts and browser tests
- `packages/cli` is the npm-published command-line interface (`@yodaos-pkg/aix-cli`, binary `aix`) — a TypeScript shell over the same engine
- `docs` is the official site for `Specification`, `Packages`, and `Play`

## Build From Source

### Build and validate the Rust workspace

From the repository root:

```bash
cargo test -p aiui-aix
cargo check -p aiui-aix --features wasm --target wasm32-unknown-unknown
```

Run the MoonBit tests from the workspace directory. The engine and adapters target JavaScript. The archive and image codecs target Wasm.

```bash
cd modules
moon update
moon test engine web --target js --deny-warn
moon test pack pack/checksum pack/jpeg --target wasm --frozen --deny-warn
```

### Measure test coverage

CI publishes three coverage reports on pushes and pull requests. Each artifact
contains HTML, LCOV and JSON reports.

| Job | Artifact | Codecov flag | Minimum line coverage |
| --- | --- | --- | ---: |
| Rust Coverage | `rust-coverage` | `rust` | 98% |
| MoonBit Coverage | `moonbit-coverage` | `moonbit` | 99% |
| npm CLI Build | `cli-coverage` | `cli` | 98% |

Pull requests and pushes to `main` upload the three LCOV reports to
[Codecov](https://app.codecov.io/gh/yodaos-project/aix) using GitHub OIDC.
Codecov waits for three uploads and checks each flag separately. The MoonBit
project check targets 99%. Patch checks are informational. CI enforces the
line coverage floors independently of the upload service.

Run MoonBit coverage from the repository root with the SDK build prerequisites installed.

```bash
(cd modules && moon update)
npm ci --prefix packages/web
npm run test:coverage --prefix packages/web
```

The command combines `moon test --enable-coverage` with Node integration tests
against instrumented JS (engine and web) and Wasm (pack, checksum and JPEG).
It stages a fresh workspace under `target/moonbit/coverage` so previous runs and
release bundles stay separate. The LCOV file at `coverage/moonbit/lcov.info`
must contain every production `.mbt` file exactly once. The 99% check uses the
combined count of lines with a recorded coverage point and counts zero hits as
uncovered. Open `coverage/moonbit/html/index.html` to inspect individual coverage
points. Multiple points can share a line, so the HTML percentage can differ.

Run Rust coverage from the repository root:

```bash
rustup toolchain install nightly-2026-01-15 --component llvm-tools-preview
cargo install cargo-llvm-cov --version 0.8.7 --locked
bash scripts/coverage-rust.sh
node scripts/coverage-summary.cjs rust coverage/rust/coverage-summary.json
```

Open `coverage/rust/html/index.html` for the annotated report. The native tests
cover the `aiui-aix` crate.
These metrics do not measure execution inside WASM or doc tests. Inline unit
tests are included in the source report. Stable Rust reports lines, functions,
and regions; branch coverage requires a separate nightly configuration.

Run CLI coverage with the Rust/WASM and Node.js toolchains installed:

```bash
npm ci --prefix packages/web
cd packages/cli
npm ci
npm run test:coverage
```

Open `packages/cli/coverage/index.html` (relative to the repository root). The
command rebuilds the CLI with source maps, then runs the existing test suite
under c8. Coverage maps back to `packages/cli/src/**/*.ts`, collects CLI child
processes and the check Worker, and includes unexecuted source files at zero
coverage. Dependencies, the shared SDK checker, and Rust/WASM internals are not
part of the CLI denominator. Ordinary `npm run build` output is unchanged.
The coverage command also verifies that every CLI source is present and that
executed functions from the child process and Worker survived source mapping.

Use `npm run build && npm test` in `packages/cli` to run the CLI tests without
coverage. The suite runs the built CLI in isolated subprocesses, using the real
WASM engine for package operations and local HTTP/WebSocket servers for preview
tests. Fixtures substitute npm registry responses, ADB processes, and browser
launches; no external registry, physical device, or browser session is needed.
Each test has its own temporary project and home directory, and shuts down its
preview processes before removing files.

Rust and CLI percentages use different instrumentation and are reported
separately; they must not be combined into one percentage. Browser/Worker SDK
parity tests continue to run in CI, but do not contribute to these metrics.

### Build the web package

The SDK compiles MoonBit to JS and linear-memory Wasm with SIMD, and builds a Wasm reader from `aiui-aix`. The first build fetches the MoonBit image library and its dependencies.

```bash
cd packages/web
npm install
npm run build
```

What this does:

- builds the reader with `wasm-pack` and tooling with `moon`
- compiles the TypeScript entrypoint
- generates publish-ready files under `packages/web/dist`

Important: publishable npm metadata is generated into `dist/package.json`. Do not publish from the package root unless you intentionally know what you are changing.

### Run the docs site locally

The docs site consumes the local web package during development.

```bash
cd docs
npm install
npm run dev
```

To test Play under the GitHub Pages base path, run these commands from the
repository root. The docs build also builds the Web SDK. Chromium scans a
directory, builds a package with progressive audio, and opens it in Inspect
with and without Web Workers.

```bash
npm ci --prefix packages/web
npm ci --prefix docs
(cd packages/web && npx playwright install chromium)
BASE_PATH=/aix npm run build --prefix docs
npm run test:play --prefix docs
```

## Development Workflow

Typical workflow:

1. Create a branch for your change.
2. Implement the change in the smallest relevant surface.
3. Run the validation commands relevant to that surface.
4. Update docs when behavior, commands, or package interfaces change.
5. Open a pull request with a clear summary and verification notes.

When changing multiple surfaces, prefer validating them in this order:

1. `crates/aix`
2. `modules`
3. `packages/web`
4. `packages/cli`
5. `docs`

This keeps the core model stable before checking derived interfaces.

## Code Style

### General

- Keep changes focused and modular.
- Prefer small, explicit functions over large mixed-responsibility blocks.
- Preserve existing naming and file organization patterns.
- Add comments only when intent would otherwise be hard to infer.

### Rust

- Run `cargo fmt --all` before opening a pull request.
- Prefer returning structured errors instead of panicking in normal flows.
- Keep public APIs small and readable.
- When adding parsing or package logic, include targeted tests when practical.

### TypeScript and web

- Keep the TypeScript surface aligned with the Rust/WASM API.
- Avoid introducing bundler-specific behavior unless it is necessary for `docs` or package distribution.
- Make build outputs reproducible from source; do not hand-edit generated `dist/` artifacts.

### Documentation and terminology

- Use `AI agents`, not `AI applications`.
- Use `Play`, not `Package Lab`.
- Use `Specification`, not `Format`, when referring to the docs information architecture.
- Keep top-level repository docs in English.
- When changing contributor or user-facing behavior, update the relevant docs in the same pull request when possible.

## Testing and Validation

Run the smallest useful set of checks for your change, and expand only when the change crosses package boundaries.

Common commands:

```bash
# Rust validation
cargo test -p aiui-aix
cargo check -p aiui-aix --features wasm --target wasm32-unknown-unknown

# Web package build
cd packages/web && npm install && npm run build

# npm CLI build and smoke test
cd packages/cli && npm install && npm run build && node dist/cli.js --help

# Docs site build
cd docs && npm install && npm run build
```

If your change affects packaging, CLI output, WASM bindings, or docs integration, mention the exact commands you ran in the pull request description.

## Release Process

This repository currently has two release tracks:

1. crates published to crates.io
2. the web package published to npm

### Release checklist

Before any release:

1. Make sure the intended version is correct in crate manifests.
2. Run baseline validation from the repository root.
3. Confirm README and docs still match the shipped behavior.
4. Make sure the release commit is merged and tagged according to your release policy.

### Publish crates to crates.io

The repository already includes a manual GitHub Actions workflow at `.github/workflows/publish-crates.yml`.

It publishes `aiui-aix` and supports dry runs. The workflow expects `CARGO_REGISTRY_TOKEN` in GitHub Actions secrets for real releases.

Validate locally with:

```bash
cargo publish -p aiui-aix --dry-run
```

### Publish the npm CLI package

The npm CLI package lives under `packages/cli` and is published as `@yodaos-pkg/aix-cli`.

Recommended process:

```bash
cd packages/cli
npm install
npm run build
npm pack --dry-run
npm publish --access public
```

The repository also includes a manual GitHub Actions workflow at `.github/workflows/publish-npm-cli.yml`; it expects `NPM_TOKEN` in GitHub Actions secrets for non-dry-run releases.

Notes:

- Run `npm ci --prefix packages/web` before building the CLI. Both builds use the same MoonBit compiler and library dependencies.
- Keep the CLI wrapper, Wasm writer and reader subdirectory together under `dist/pkg/`.
- The Web SDK build reads its version from `crates/aix/Cargo.toml` and generates npm metadata in `packages/web/dist/`. Publish the Web SDK from that directory.

If a release includes both crates and npm:

1. publish `aiui-aix`
2. build and publish `@yodaos-pkg/aix`
3. build and publish `@yodaos-pkg/aix-cli`
4. verify the docs site still resolves the released package as expected

## Pull Request Guidelines

- Keep each pull request scoped to one logical change.
- Include context, what changed, and how you verified it.
- Link related issues when relevant.
- Call out breaking changes explicitly.
- Include screenshots only when the docs UI or `Play` experience changes.

Good pull requests are easy to review because they explain:

- what changed
- why it changed
- how it was validated

## Reporting Issues

When filing an issue, include as much of the following as possible:

- the package or surface involved (`crates/aix`, `modules`, `packages/web`, `packages/cli`, or `docs`)
- reproduction steps
- expected behavior
- actual behavior
- sample `.aix` artifact or minimal fixture when relevant
- platform details if the issue appears environment-specific

## Questions

If you are unsure where a change belongs, start with the smallest surface that can own it cleanly. If the change affects package semantics, begin in `crates/aix` and let the CLI, web, and docs layers follow from there.
