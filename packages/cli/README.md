# @yodaos-pkg/aix-cli

[简体中文](README.zh-CN.md)

Command-line tool for packing, inspecting, installing, and previewing **AIX**
(AI eXecutable) packages.

## Table of Contents

- [Installation](#installation)
- [Package Commands](#package-commands)
  - [`aix pack`](#aix-pack-input_dir)
  - [`aix check`](#aix-check-input_dir)
  - [`aix show`](#aix-show-input)
  - [`aix list`](#aix-list-aix_file)
  - [`aix optimize`](#aix-optimize-aix_file)
- [Device Commands](#device-commands)
  - [`aix device`](#aix-device-action)
  - [`aix install`](#aix-install-input)
  - [`aix uninstall`](#aix-uninstall-input)
  - [`aix launch-page`](#aix-launch-page-input-path)
  - [`aix launch-widget`](#aix-launch-widget-input-path)
  - [`aix widget-layout`](#aix-widget-layout-show)
- [Preview Commands](#preview-commands)
  - [`aix preview`](#aix-preview-input)
  - [`aix runtime`](#aix-runtime)
- [Development](#development)
- [License](#license)

## Installation

```bash
npm install -g @yodaos-pkg/aix-cli
```

## Package Commands

### `aix pack <INPUT_DIR>`

Packs a directory into `.aix`. Packing validates JSON, converts supported text
to UTF-8, generates a UUID v4 `VERSION`, and writes
`META-INF/aix/manifest.json`.

Packing creates or reuses `<project>/.aix/agent-id` and stores its normalized ID
in the manifest as `agent_id`. Repacking changes `VERSION` but retains Agent
identity. The local `.aix/` directory is excluded from the archive. To retain
identity across checkouts or CI builds, share the same `.aix/agent-id` file.
Deleting it creates a new identity on the next pack or directory command.

```bash
aix pack ./my-agent
aix pack ./my-agent -o my-app.aix
aix pack ./my-agent --engine '^0.14.0'
aix pack ./my-agent --log-time
```

JS/TS is minified by default without changing source files. `--optimize`
additionally optimizes JSON, PNG, and JPEG:

```bash
aix pack ./my-agent --optimize
aix pack ./my-agent -O --opt-level 3
```

Without `--engine`, the range comes from `app.json.engine`, then `*`.
`.aixignore` uses `.gitignore` syntax. `--log-time` timestamps pack logs.

### `aix check <INPUT_DIR>`

Run static checks without writing an artifact. Checks include `app.json`,
Page and Widget entries, local components, JS/TS syntax,
Page `schema.data` JSON Schemas, and direct API calls
with known permission requirements. Errors exit with status 1; warnings do not.
Use `--format json` for structured diagnostics. Dynamic permission use and
host components may need manual review.

```bash
aix check ./my-agent
aix check ./my-agent --format json
```

Each page listed in `app.json` must set `description` or `navigationBarTitleText`
to a string containing at least one non-whitespace character. Set it in the
page’s `<script def>` block or, for multi-file pages, its `.json` file. If neither
field qualifies, the checker reports `AIX050`. The app title does not count.

Text output shows check stages on stderr, with an animated spinner in a
terminal. Startup status appears before loading command modules and is replaced
by later stages on the same progress line. Checks run
in a Worker so progress remains responsive during source analysis. JSON
mode omits progress and keeps stdout machine-readable.
The final checklist lists JSON/text validation, App/Page/Widget/component structure,
JS/TS syntax, permissions, and Page JSON Schemas. Each item retains its passed, warning, failed, or skipped status,
with work counts and diagnostic counts. Checks blocked by invalid inputs or with
no applicable work are marked skipped with a reason.

```text
✔ JSON syntax and text encoding (2 files)
✔ App, Page, Widget, and component structure
✔ JS/TS syntax (1 script)
✔ Permission declarations and direct API use
✔ Page JSON Schemas (1 schema)
0 diagnostic(s)
```

JS/TS syntax checks include `.ts`, `.mts`, `.cts`, and Ink `<script lang="ts">`
blocks, retaining original file locations. TypeScript semantic checks, import
resolution, and compiler-option validation are currently excluded. No type
environment is loaded. Checks never emit files or run project code.

The complete check engine is shared with the Web SDK. The CLI reads the directory
and formats diagnostics; the shared checker has no filesystem or network access.

Page schemas are checked against their `$schema` draft (2020-12 by default),
including nested keywords, patterns, and local references. Missing or null
`schema.data` is accepted. External references are not fetched; unresolved refs
are errors. This checks declarations, not runtime data. Invalid schemas use diagnostic code `AIX047`.

### `aix show <INPUT>`

Prints the effective Agent Definition JSON without ADB. `show` and `install`
use the same resolver.

```bash
aix show ./my-agent
aix show ./bundle.aix --compact
aix show ./my-agent -o ./agent.json
```

### `aix list <AIX_FILE>`

Lists archive entries and sizes. `aix ls` is an alias.

```bash
aix list bundle.aix
aix ls bundle.aix
```

### `aix optimize <AIX_FILE>`

Optimizes JSON, PNG, and JPEG in an existing package:

```bash
aix optimize input.aix -o output.aix --level 2
```

## Device Commands

All device commands accept `-s, --serial <serial>`. One online authorized ADB
device is selected automatically; multiple devices open an interactive
selector. Non-interactive shells must pass `--serial`.

Active stages show a spinner. Completed intermediate stages collapse to one
check-mark line; only the latest result keeps detailed information.

### `aix device [ACTION]`

```bash
aix device
aix device set-dev
aix device unset-dev
```

The read-only form shows Developer Mode, Widget readiness and layout, and
installed `.aix` Agents. Changing Developer Mode reloads all Widgets; dynamic
Widgets must then be launched again.

### `aix install <INPUT>`

Packs a project or accepts `.aix`, then submits it to AIUI DEVELOP over ADB.

```bash
aix install ./my-agent
aix install ./bundle.aix
aix install ./my-agent --definition ./agent.json --serial <serial>
```

Directories reuse `.aix/agent-id`; artifacts use manifest `agent_id`, falling
back to `VERSION` only for legacy packages without that identity. Both forms
resolve to the same `develop.rokid.agent.<id>` after packing a project.
`optimize` preserves the identity. `agent.json` may
override generated metadata except `agentId`. Apply and phone-upload results
are validated; phone confirmation does not prove cloud indexing.

### `aix uninstall <INPUT>`

Remove one DEVELOP Agent by project directory, `.aix` file, or Agent ID:

```bash
aix uninstall ./my-agent
aix uninstall ./bundle.aix
aix uninstall develop.rokid.mobility.ride --serial <serial>
```

The device must confirm local removal and dispatch. Cloud removal is not
verified, and the command does not guarantee that an already open Page closes.

### `aix launch-page <INPUT> [PATH]`

Open an installed Agent page using a project directory or `.aix` file:

```bash
aix launch-page ./my-agent
aix launch-page ./bundle.aix
aix launch-page ./my-agent pages/index/index
```

For single-file debugging, connect an ADB-authorized device and enable AIUI
Developer Mode with `aix device set-dev`, then run:

```bash
aix launch-page ./counter.ink
aix launch-page ./counter.ink --card --params '{"count":7}'
aix launch-page ./counter.ink --params-file ./params.json --serial DEVICE_SERIAL
```

Pages open full screen by default. Use `--card` for a card, `--params <JSON>` or
`--params-file <FILE>` for initial parameters, and `--serial <SERIAL>` to select a
device. Parameters must be a JSON object.

Use a nonempty UTF-8 `.ink` file no larger than 128 KiB, containing one `<page>`
block. `<style>` and `<script setup>` are optional; `lang="ts"` supports TypeScript.
Single-file inputs do not accept an additional `[PATH]` or support Widgets.

After editing, rerun the same command to see the changes. The page restarts and
its in-memory state resets.

### `aix launch-widget <INPUT> <PATH>`

```bash
aix launch-widget ./my-agent widgets/order/index
aix launch-widget ./my-agent widgets/order/index --position 2
```

Size comes from `app.json.widgets[].family`. Compatible placements are kept.
Position conflicts replace overlapping overlay Widgets; when no space remains,
old overlay placements are cleared. Persistent Widgets are never removed.

When needed, the command runs
`prepare -> push widget-config.json -> widget-apply -> open`. A missing runtime
placement causes one layout reapply and Open retry.

### `aix widget-layout [show]`

```bash
aix widget-layout
aix widget-layout show
aix widget-layout --clear
aix widget-layout --clear --yes
```

Show is read-only. Clear preserves the grid, empties both module arrays, and
asks for confirmation unless `--yes` is supplied.

## Preview Commands

### `aix preview <INPUT>`

Previews an artifact or source directory with `@yodaos-pkg/ink`:

```bash
aix preview bundle.aix
aix preview ./my-agent
aix preview bundle.aix --launch
aix preview bundle.aix --launch --launch-target current
```

By default, a local server starts and prints its URL. The `blank` viewport is
`480x352`; `current` uses `448x150`.

Export static HTML without starting a server:

```bash
aix preview bundle.aix --html-out ./artifacts/preview.html
```

`--html-out` cannot be combined with `--launch`. For live reload through
WebSocket, use:

```bash
aix preview ./my-agent --dev
aix preview ./my-agent --dev --launch
```

### `aix runtime`

```bash
aix runtime versions
aix runtime current
aix runtime select
```

- `versions` lists stable versions and the effective selection.
- `current` prints only the resolved version.
- `select` saves an interactive choice to `~/.aix/runtime.json`.

Choose the registry with `AIX_NPM_REGISTRY=npm` (default) or
`AIX_NPM_REGISTRY=npmmirror`.

## Development

```bash
npm ci --prefix ../../crates/aix-web
npm ci
npm run build
node dist/cli.js --help
```

The CLI and Web SDK share the MoonBit engine and the `aiui-aix` reader. Install MoonBit, wasm-pack and the Rust `wasm32-unknown-unknown` target before building.

## License

MIT
