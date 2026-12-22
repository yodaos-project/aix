# @yodaos-pkg/aix-cli

用于打包、检查、安装和预览 **AIX**（AI eXecutable）包的命令行工具。

## 目录

- [安装](#安装)
- [包管理命令](#包管理命令)
- [设备命令](#设备命令)
- [预览命令](#预览命令)
- [开发](#开发)
- [许可证](#许可证)

## 安装

```bash
npm install -g @yodaos-pkg/aix-cli
```

## 包管理命令

### `aix pack <INPUT_DIR>`

将目录打包为 `.aix`。打包时会校验 JSON，将支持的文本转换为 UTF-8，生成 UUID v4 `VERSION`，并写入 `META-INF/aix/manifest.json`。

打包时创建或复用 `<项目>/.aix/agent-id`，将规范化后的 ID 写入 Manifest 的
`agent_id` 字段。重新打包会更新 `VERSION`，但保持 Agent 身份不变；本地 `.aix/`
目录不进入归档。跨源码检出或 CI 构建保持身份时，需要共享同一份 `.aix/agent-id`。
删除该文件后，下次打包或目录命令会生成新身份。

```bash
aix pack ./my-agent
aix pack ./my-agent -o my-app.aix
aix pack ./my-agent --engine '^0.14.0'
aix pack ./my-agent --log-time
```

JS/TS 默认压缩但不会修改源文件。传入 `--optimize` 会进一步优化 JSON、PNG 和 JPEG：

```bash
aix pack ./my-agent --optimize
aix pack ./my-agent -O --opt-level 3
```

当图片格式与后缀不符时，`aix check` 会报告警告 `AIX051`。`pack` 和 `optimize` 会在标准错误流中提示，保留原路径，并按实际格式选择图片优化器。例如，名为 `photo.png` 的 JPEG 在启用优化时会使用 JPEG 优化器。

未传 `--engine` 时优先使用 `app.json.engine`，否则使用 `*`。 `.aixignore` 遵循 `.gitignore` 语法；`--log-time` 为日志添加时间戳。

### `aix check <INPUT_DIR>`

仅检查源目录，不生成归档。校验 `app.json`、Page 和 Widget 入口、本地组件引用、JS/TS 语法、Page JSON Schema，以及可静态识别的权限使用；与 `pack` 一样遵循 `.aixignore`。存在 error 时退出码为 1，warning 不影响退出码。`--format json` 输出包含文件、行列、级别和规则编号的诊断列表。

```bash
aix check ./my-agent
aix check ./my-agent --format json
```

`app.json` 中声明的每个页面都要在 `.ink` 的 `<script def>` 块或多文件页面的 `.json` 中填写 `description` 和 `navigationBarTitleText` 中的至少一项。值必须是包含非空白字符的字符串。缺失、`null`、空字符串和纯空白都不算有效值。两项都无效时会报 `AIX050`。应用标题不能代替页面配置。

文本模式在 stderr 展示扫描文件、加载检查器、源码与 Schema 校验及诊断收集等阶段，终端中显示动态进度。加载 CLI 命令模块之前即显示启动状态，后续阶段在同一进度行覆盖它。最终清单逐项保留 JSON/文本、App/Page/Widget/组件结构、JS/TS 语法、权限及 Page JSON Schema 五项检查的结果，并显示实际检查数量和诊断数量。每项分别标明通过、警告、失败或跳过；无适用输入或被无效输入阻断的检查会注明跳过原因。检查在 Worker 中运行，源码分析期间进度仍会刷新。`--format json` 不输出进度，stdout 保持为结构化诊断。

JS/TS 语法检查覆盖 `.ts`、`.mts`、`.cts` 和 Ink `<script lang="ts">` 块，并保留原始文件行列。暂不进行 TypeScript 语义检查、导入解析或编译选项校验，不加载类型环境，也不执行或编译项目代码。

Web SDK 的 `AIX.checkFromSource` 和 `AIX.checkFromFiles` 共用相同检查引擎，支持 `onProgress` 回调及逐项 `check_finished` 结果。SDK 本身不访问文件系统或网络。

权限检查识别 `navigator.geolocation`、`navigator.mediaDevices.getUserMedia()` 和媒体库读取等直接调用。动态参数与宿主组件无法在本地确认时会给出 warning。检查通过不代表运行时和平台权限一定可用。

| 已识别调用 | 所需声明 |
| --- | --- |
| `navigator.geolocation.getCurrentPosition()` / `watchPosition()` | `GEOLOCATION` |
| `navigator.mediaDevices.getUserMedia({ audio: true })` | `RECORD_AUDIO` |
| `navigator.mediaDevices.getUserMedia({ video: true })` | `CAMERA` |
| 媒体类型确定的 `navigator.mediaLibrary.list()` / `get()` | `READ_MEDIA_IMAGES` 或 `READ_MEDIA_AUDIO` |

网络调用缺少 `INTERNET`、以及 `mediaLibrary.save()` 调用会产生 warning。第一版检查已包含的 JS/TS 文件和 Ink `<script>` 块中的直接调用；别名和动态构造调用暂不覆盖。

### `aix show <INPUT>`

在不使用 ADB 的情况下输出生效的 Agent Definition JSON。 `show` 与 `install` 使用同一个解析器。

```bash
aix show ./my-agent
aix show ./bundle.aix --compact
aix show ./my-agent -o ./agent.json
```

### `aix list <AIX_FILE>`

列出归档条目及大小；`aix ls` 是别名。

```bash
aix list bundle.aix
aix ls bundle.aix
```

### `aix optimize <AIX_FILE>`

优化已有包中的 JSON、PNG 和 JPEG：

```bash
aix optimize input.aix -o output.aix --level 2
```

## 设备命令

所有设备命令接受 `-s, --serial <serial>`。连接多个设备时打开交互式选择器；只有一个在线且已授权的 ADB 设备时会自动选择。非交互 Shell 必须传入 `--serial`。

活动阶段显示 spinner；已完成的中间阶段折叠为一行勾选结果，只有最新结果保留详细信息。

### `aix device [ACTION]`

```bash
aix device
aix device set-dev
aix device unset-dev
```

只读形式显示开发者模式、Widget 就绪状态与布局，以及已安装的 `.aix` Agent。更改开发者模式会重新加载全部 Widget，之后必须再次启动动态 Widget。

### `aix install <INPUT>`

打包项目或接收 `.aix`，然后通过 ADB 提交到 AIUI DEVELOP。

```bash
aix install ./my-agent
aix install ./bundle.aix
aix install ./my-agent --definition ./agent.json --serial <serial>
```

目录使用 `.aix/agent-id`，产物优先使用 Manifest 的 `agent_id`，仅旧包缺少身份字段时回退到 `VERSION`。项目打包后，两种输入会解析为相同的 `develop.rokid.agent.<id>`；`optimize` 也会保留该身份。 `agent.json` 可以覆盖生成的元数据，但不能覆盖 `agentId`。Apply 和手机上传结果会被校验；手机确认不代表云端已完成索引。

### `aix uninstall <INPUT>`

按项目目录、`.aix` 文件或明确的 `develop.rokid.*` Agent ID，从设备删除单个 DEVELOP Agent：

```bash
aix uninstall ./my-agent
aix uninstall ./bundle.aix
aix uninstall develop.rokid.mobility.ride --serial <serial>
```

命令直接调用设备的 `remove`，无需 Prepare 或 Push。成功要求设备确认本地清理完成且派发已接受；不代表云端删除完成。它不保证关闭已打开的页面，也不会删除内置 Agent。

### `aix launch-page <INPUT> [PATH]`

打开已安装 Agent 的页面，输入可以是项目目录或 `.aix` 文件：

```bash
aix launch-page ./my-agent
aix launch-page ./bundle.aix
aix launch-page ./my-agent pages/index/index
```

单文件调试前，连接已通过 ADB 授权的设备，并执行 `aix device set-dev` 开启 AIUI 开发者模式，然后运行：

```bash
aix launch-page ./counter.ink
aix launch-page ./counter.ink --card --params '{"count":7}'
aix launch-page ./counter.ink --params-file ./params.json --serial DEVICE_SERIAL
```

默认全屏显示，`--card` 改为卡片。使用 `--params <JSON>` 或 `--params-file <FILE>` 传入初始参数，参数必须是 JSON 对象；使用 `--serial <SERIAL>` 选择设备。

`.ink` 文件需要非空、采用 UTF-8 编码且不超过 128 KiB，包含唯一的 `<page>` 块。`<style>` 和 `<script setup>` 可选，`lang="ts"` 支持 TypeScript。单文件输入不能追加 `[PATH]`，不支持 Widget。

修改文件后，重新执行同一命令即可查看变化。页面会重新启动，内存状态也会重置。

### `aix launch-widget <INPUT> <PATH>`

```bash
aix launch-widget ./my-agent widgets/order/index
aix launch-widget ./my-agent widgets/order/index --position 2
```

尺寸来自 `app.json.widgets[].family`，并保留兼容的 placement。位置冲突时替换重叠的 overlay Widget；没有空间时清理旧的 overlay placement，persistent Widget 永远不会被移除。

必要时命令执行 `prepare -> push widget-config.json -> widget-apply -> open`。Runtime 缺少 placement 时会重新应用一次布局并重试 Open。

### `aix widget-layout [show]`

```bash
aix widget-layout
aix widget-layout show
aix widget-layout --clear
aix widget-layout --clear --yes
```

`show` 为只读操作。 `clear` 保留网格、清空两个模块数组；除非传入 `--yes`，否则会要求确认。

## 预览命令

### `aix preview <INPUT>`

使用 `@yodaos-pkg/ink` 预览产物或源码目录：

```bash
aix preview bundle.aix
aix preview ./my-agent
aix preview bundle.aix --launch
aix preview bundle.aix --launch --launch-target current
```

默认启动本地服务器并打印 URL。 `blank` viewport 为 `480x352`，`current` 使用 `448x150`。

所有目录预览模式都使用与 `pack` 相同的源码收集规则：路径统一为 `/`，根目录和嵌套目录的
`.aixignore` 规则按所在目录生效，规则文件和各层级的 `.aix/` 本地缓存均被排除。
JSON、JS、TS 和 Ink 文本使用与打包相同的编码解码器转换为 UTF-8，其他资源保留原始字节。
忽略规则无效或支持的文本无法解码时，快照生成失败；热重载会保留上一次有效快照。

快照保留优化前的源码：预览不压缩脚本、不转译 TypeScript、不校验 JSON，也不优化图片。
`VERSION` 和 `META-INF/aix/*` 是打包阶段另外生成的条目。显式存在于源码中的 `VERSION`
仍会显示在预览中，但 `pack` 会拒绝该文件。

不启动服务器时导出静态 HTML：

```bash
aix preview bundle.aix --html-out ./artifacts/preview.html
```

`--html-out` 不能与 `--launch` 同时使用。需要 WebSocket 热重载时：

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

- `versions` 列出稳定版本和当前生效选择；
- `current` 只输出解析后的版本；
- `select` 将交互式选择保存到 `~/.aix/runtime.json`。

使用 `AIX_NPM_REGISTRY=npm`（默认）或 `AIX_NPM_REGISTRY=npmmirror` 选择 Registry。

## 开发

```bash
npm ci --prefix ../web
npm ci
npm run build
node dist/cli.js --help
```

CLI 和 Web SDK 共享 MoonBit 工具链与 `aiui-aix` 读取器。构建前请安装 MoonBit、wasm-pack 和 Rust 的 `wasm32-unknown-unknown` 目标。

## 许可证

MIT
