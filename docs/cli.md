# @yodaos-pkg/aix-cli

Command-line tool for packing, inspecting, installing, and previewing **AIX**
(AI eXecutable) packages.

## Table of Contents

- [Installation](#installation)
- [Package Commands](#package-commands)
- [Device Commands](#device-commands)
- [Preview Commands](#preview-commands)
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

If an image's signature disagrees with its extension, `aix check` reports
warning `AIX051`. Both `pack` and `optimize` warn on stderr, preserve the
path, and use the detected format for image optimization. For example, a JPEG
named `photo.png` goes through the JPEG optimizer when optimization is enabled.

Without `--engine`, the range comes from `app.json.engine`, then `*`.
`.aixignore` uses `.gitignore` syntax. `--log-time` timestamps pack logs.

The CLI embeds media declared as Progressive Assets. To store fragments
remotely, use the [Web SDK upload callback](/api#progressive-assets).

### `aix check <INPUT_DIR>`

Checks source files without creating an artifact. It validates `app.json`, Page
and Widget entries, local component references, JS/TS syntax,
Page JSON Schemas, and statically recognizable permission use. It applies `.aixignore` like `pack`. Errors make
the command exit with status 1; warnings do not. `--format json` emits a
machine-readable diagnostic list with file, line, column, severity, and rule
code.

```bash
aix check ./my-agent
aix check ./my-agent --format json
```

Each page listed in `app.json` must set `description` or `navigationBarTitleText`
to a string containing at least one non-whitespace character. Set it in the
page’s `<script def>` block or, for multi-file pages, its `.json` file. If neither
field qualifies, the checker reports `AIX050`. The app title does not count.

Text mode reports scanning, checker loading, source/schema validation, and
diagnostic collection on stderr. A terminal displays an animated
spinner; checking runs in a Worker to keep it responsive. `--format json`
disables progress and preserves the structured report on stdout.
Startup status appears before loading the CLI command modules and is replaced
by later stages on the same progress line.
The final checklist preserves each check result: JSON/text validation,
App/Page/Widget/component structure, JS/TS syntax, permission declarations and
direct API use, and Page JSON Schemas. Items show passed, warning, failed, or skipped status, work counts,
and diagnostic counts. Checks with no applicable input or blocked by invalid
input show a skip reason instead of a success marker.

JS/TS syntax checks include `.ts`, `.mts`, `.cts`, and Ink `<script lang="ts">`
blocks, preserving original file locations. TypeScript semantic checks, import
resolution, and compiler-option validation are currently excluded. No type
environment is loaded. Checks never emit files or run project code.

The CLI and Web SDK use the same in-memory MoonBit check engine. The CLI reads
source files and formats diagnostics; the shared checker has no filesystem or
network access. Web callers use `AIX.checkFromSource(files)` or
`AIX.checkFromFiles(files)`. Both accept an optional `{ onProgress(event) {} }`
argument. `check_finished` events include a `CheckResult` for each of the five
items in the final checklist.

Page `schema.data` is validated as a JSON Schema, including nested keyword
types, regex patterns, and local `$ref` targets. Drafts 4, 6, 7, 2019-09, and
2020-12 are selected through `$schema`; without it, 2020-12 is used. Invalid
schemas produce `AIX047`. Missing or null `schema.data` remains accepted for
pages without inputs. External `$ref` resources are not fetched and unresolved
references are errors. This validates the schema declaration, not runtime page
data. `pack` and the AIX reader retain their existing schema pass-through behavior.

Permission analysis recognizes direct calls such as `navigator.geolocation`,
`navigator.mediaDevices.getUserMedia()`, and media-library reads. Dynamic
arguments and host-provided components produce warnings when they cannot be
verified locally. A clean result does not prove runtime or platform permission
availability.

| Recognized use | Required declaration |
| --- | --- |
| `navigator.geolocation.getCurrentPosition()` / `watchPosition()` | `GEOLOCATION` |
| `navigator.mediaDevices.getUserMedia({ audio: true })` | `RECORD_AUDIO` |
| `navigator.mediaDevices.getUserMedia({ video: true })` | `CAMERA` |
| `navigator.mediaLibrary.list()` / `get()` with a known media type | `READ_MEDIA_IMAGES` or `READ_MEDIA_AUDIO` |

Network calls without `INTERNET` and `mediaLibrary.save()` produce warnings.
This first version checks direct calls in included
JS/TS files and Ink `<script>` blocks; aliases and dynamically constructed
calls are outside its coverage.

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

Remove one DEVELOP Agent from the device by project directory, `.aix` file, or
explicit `develop.rokid.*` Agent ID:

```bash
aix uninstall ./my-agent
aix uninstall ./bundle.aix
aix uninstall develop.rokid.mobility.ride --serial <serial>
```

This calls the device's `remove` operation without Prepare or Push. Success
requires local removal and dispatch confirmation; cloud removal is not verified.
It does not guarantee that an already open Page closes, and it cannot remove
built-in Agents.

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

Directory previews use the packer's source collection rules in every preview
mode: paths use `/`, root and nested `.aixignore` rules apply within their
directory, and rule files and local `.aix/` caches are excluded. JSON, JS, TS,
and Ink text is normalized to UTF-8 with the same encoding decoder as `pack`;
other resource bytes are preserved. Invalid ignore rules or undecodable supported
text fail snapshot creation; live reload retains the last valid snapshot.

The snapshot contains source files before optimization: preview does not minify
scripts, transpile TypeScript, validate JSON, or optimize images. Packing adds
generated `VERSION` and `META-INF/aix/*` entries separately. An explicit source
`VERSION` remains visible in preview, although `pack` rejects it.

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
npm ci --prefix ../web
npm ci
npm run build
node dist/cli.js --help
```

The CLI and Web SDK share the MoonBit engine and the `aiui-aix` reader. Install MoonBit, wasm-pack and the Rust `wasm32-unknown-unknown` target before building.

## License

MIT
