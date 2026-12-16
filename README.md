# AIX

[![CI](https://github.com/yodaos-project/aix/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/yodaos-project/aix/actions/workflows/ci.yml?query=branch%3Amain)
[![Rust coverage](https://img.shields.io/codecov/c/github/yodaos-project/aix/main?flag=rust&label=Rust%20coverage)](https://app.codecov.io/gh/yodaos-project/aix)
[![MoonBit coverage](https://img.shields.io/codecov/c/github/yodaos-project/aix/main?flag=moonbit&label=MoonBit%20coverage)](https://app.codecov.io/gh/yodaos-project/aix)
[![CLI coverage](https://img.shields.io/codecov/c/github/yodaos-project/aix/main?flag=cli&label=CLI%20coverage)](https://app.codecov.io/gh/yodaos-project/aix)

**Build, inspect, and deliver AI agents with interactive interfaces.**

AIX (AI eXecutable) is a portable package format for AI agents. One `.aix` file brings together an agent's resources, Ink pages and widgets, input schemas, and the metadata a host needs to present them. AIX derives an agent-facing tool surface from those pages, so the same package can be inspected by developers and used by a compatible runtime.

AIX extends the [Open Agent Format](https://openagentformat.com/spec.html): agent instructions and other OAF resources remain intact while AIX adds an inspectable UI and a distributable archive.

[简体中文](README.zh-CN.md) · [Specification](docs/spec.md) · [CLI guide](docs/cli.md) · [Web API](docs/api.md) · [Play](https://yodaos-project.github.io/aix/play)

## Get started

Install the CLI from npm, then check and package an AIX project:

```bash
npm install -g @yodaos-pkg/aix-cli

aix check ./my-agent
aix pack ./my-agent -o my-agent.aix
aix list ./my-agent.aix
```

`check` reports static source issues without creating a package. `pack` writes the distributable `.aix` file and its manifest. `list` shows its contents. For an existing project, use `aix preview ./my-agent` to open a local preview, or `aix show ./my-agent` to inspect the effective Agent Definition.

An AIX project typically looks like this:

```text
my-agent/
├── AGENTS.md             # Agent identity and instructions
├── app.json              # Pages, widgets, and app metadata
└── pages/                # Ink page code and assets
```

The packer generates `VERSION` and `META-INF/aix/manifest.json`; keep those generated files out of the source directory. See the [Specification](docs/spec.md) for the complete package model and page formats.

## From source to device

| Step | What it does | Command |
| --- | --- | --- |
| Check | Find supported source and permission issues | `aix check ./my-agent` |
| Preview | Run a local Ink preview | `aix preview ./my-agent` |
| Package | Produce a portable artifact | `aix pack ./my-agent -o my-agent.aix` |
| Inspect | Examine files or the effective Agent Definition | `aix list my-agent.aix` / `aix show my-agent.aix` |
| Install | Submit the agent to a connected Rokid Glasses device over ADB | `aix install my-agent.aix` |

The CLI also supports launching installed pages and widgets, device inspection, and package optimization. See the [CLI guide](docs/cli.md) for options and device requirements. Static checks and a local preview are development aids; behavior on a device depends on the host runtime.

## What the package provides

- **An inspectable interface.** Ink pages and widgets, assets, and app metadata travel together in one archive.
- **Agent-callable pages.** Page schemas become OpenAI-style tool definitions with layout and target hints; the host decides how to use them.
- **Portable inspection.** Read package files, pages, and derived tools from Rust, a browser, or the CLI.
- **Integrity and compatibility metadata.** Generated manifests record entry digests, a content-derived package ID, and an engine range. Publishers can optionally sign a package with Ed25519; a verifier must use a trusted public key.

## Use AIX in your application

| Surface | Package | Use it for |
| --- | --- | --- |
| Rust reader | [`aiui-aix`](crates/aix) | Read packages, inspect pages and tools, and verify signatures; supports `no_std + alloc`. |
| MoonBit packer | [`aix/engine`](modules) | Build and optimize packages in memory. |
| Web / TypeScript | [`@yodaos-pkg/aix`](packages/web) | Read, pack, and inspect `.aix` files through WASM. |
| CLI | [`@yodaos-pkg/aix-cli`](packages/cli) | Check, preview, package, inspect, and install from a terminal. |

For example, the Web package can inspect a file selected in the browser:

```ts
import { AIX } from "@yodaos-pkg/aix";

const packageFile = await AIX.From(file);
console.log(packageFile.getPages());
console.log(packageFile.getTools());
```

See the [Web API](docs/api.md) for setup and the full API. You can also use [Play](https://yodaos-project.github.io/aix/play) to inspect an `.aix` file in the browser.

## Develop this repository

The Rust reader lives in `crates/aix`. The [MoonBit workspace](modules) builds the shared tooling for `packages/web` and `packages/cli`. The documentation site lives in `docs`.

```bash
cargo test -p aiui-aix
cargo check -p aiui-aix --no-default-features
cargo check -p aiui-aix --features wasm --target wasm32-unknown-unknown
npm ci --prefix packages/web
npm run build --prefix packages/web
npm ci --prefix packages/cli
npm run build --prefix packages/cli
```

Install MoonBit, wasm-pack and Node.js 22+ before building the SDK or CLI. The WASM check needs the `wasm32-unknown-unknown` target. See [RELEASING.md](RELEASING.md) for versioning and publishing.

MoonBit coverage combines unit tests and SDK integration tests for the JS and Wasm
targets. CI requires 99% line coverage across the three MoonBit modules.
Rust and CLI coverage each require 98%. Rust measures the native
`aiui-aix` tests. CLI coverage includes
all TypeScript sources, command subprocesses, and the check Worker.
The CLI also enforces 98% with every line containing an unexecuted branch
counted as uncovered, so Codecov's handling of partial lines cannot hide a
coverage regression behind a higher C8 line percentage.

```bash
rustup toolchain install nightly-2026-01-15 --profile minimal --component llvm-tools-preview --target wasm32-unknown-unknown
cargo install cargo-llvm-cov --version 0.8.7 --locked
bash scripts/coverage-rust.sh
(cd modules && moon update)
npm ci --prefix packages/web
npm run test:coverage --prefix packages/web
npm ci --prefix packages/cli
npm run test:coverage --prefix packages/cli
```

HTML, LCOV, and JSON reports are written to `coverage/rust`, `coverage/moonbit`, and `packages/cli/coverage`.

## License

MIT
