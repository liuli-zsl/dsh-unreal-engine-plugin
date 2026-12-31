# Unreal Engine Plugin for DeepSeek Harness

[English](README.md) | 中文

用 DeepSeek Harness 连接 Unreal Editor，读取当前关卡，或通过编辑器工具集操作 Actor 和资产。
插件当前版本为 **1.3.1**，支持 UE 5.8 和 5.9。[配置共享资料库路径](#配置共享资料库路径)后可查 235 个开发专题、复查引擎升级和独立分析 Unreal Insights 录制。

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [Epic 上游插件](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin)

[用 AI 智能体运行编辑器 Python](skills/unreal-mcp/references/python-agents.md)。先用只读示例核对引擎版本，再按版本选择工具集注册和测试方式。

## 安装

需要 DeepSeek Harness `>=0.2.0-rc.2 <0.5.0-0`，以及包含 Unreal MCP 和所需工具集的编辑器。[包清单](package.json) · [已核对的引擎版本](#平台与验证边界)

市场条目和 GitHub 仓库都叫 `dsh-unreal-engine-plugin`。Harness 加载的包名仍是 `dsh-unreal-engine-skills`。已有安装无需改包名或端口。

### 从插件市场安装

1. 在 `dshmarket` 的「发现」中搜索 [dsh-unreal-engine-plugin](https://awesome-dsh-plugin.com/p/liuli-zsl/dsh-unreal-engine-plugin/)，安装作者为 `liuli-zsl` 的条目。如果搜不到，可以[从 GitHub 安装](#从-github-安装)。两种方式都使用公开的 `main` 分支。
2. 打开目标 Unreal 工程，启用 Unreal MCP 和 All Toolsets（或所需的独立工具集），按提示重启编辑器。如果 MCP 服务尚未启动，在编辑器控制台运行 `ModelContextProtocol.StartServer`。[编辑器侧配置](#编辑器侧配置每个工程一次)
3. 在 Harness 中输入 **“用 Unreal MCP 读取当前打开的关卡名。”** 将返回的名称与目标编辑器中打开的关卡核对。[连接验证](#验证)

通过 GitHub 来源安装的用户可在 `dshmarket` 检查更新。遇到安装或连接问题，可在仓库向维护者 `liuli-zsl` 反馈。[GitHub Issues](https://github.com/liuli-zsl/dsh-unreal-engine-plugin/issues)

### 从 GitHub 安装

```sh
dsh plugin --profile web add github:liuli-zsl/dsh-unreal-engine-plugin
```

以上命令用于 `dsh web`。官方桌面端优先从应用内的**插件**页填写 GitHub 来源安装。
命令行管理 `desktop` 需要使用 Desktop 安装的命令，先初始化 profile 并完全退出应用；npm 安装的 CLI
不能管理该 profile。参见[官方 CLI 说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/README.md)。[插件补丁](cordis.patch.yml)注册 `unreal-engine-skills` 和两个独立的 MCP 客户端，`unreal-mcp` 连接编辑器，`unreal-insights` 按需分析录制。

### 从本地目录安装（开发）

本地开发优先使用 `link:<插件绝对路径>` 指向源码目录。先在仓库根目录执行 `pnpm install --frozen-lockfile`，确保宿主可以加载依赖 `@deepseek-ai/schemastery`。桌面端在插件管理器中填写上述路径。Web 版可将命令中的占位符替换成实际绝对路径后执行。

```sh
dsh plugin --profile web add "link:<插件绝对路径>"
```

如果 profile 已经引用这个路径，保留现有设置即可。包管理器在 Windows 上可能通过 `node_modules` 内的目录联接访问原仓库。

### 配置共享资料库路径

准备一份可信的 [unreal-engine-skills-library](https://github.com/liuli-zsl/unreal-engine-skills-library) 本地仓库，确认其中的 `Tools/link_plugin.py` 支持写入 `library.json`。各插件可以共用这一个目录。保留通用库源码，避免再把它注册成独立技能。进入实际安装的插件根目录（包含 `package.json` 和 `skills/`），把下方的 `<library>` 替换为资料库路径，使用 Python 3.11 或更高版本执行。macOS 或 Linux 使用 `python3`。

```sh
python -B "<library>/Tools/link_plugin.py" .
python -B "<library>/Tools/link_plugin.py" . --check
```

工具将资料库根目录的绝对路径写入 `skills/all-skills/library.json`。插件直接读取该目录中的资料和脚本。这个本机配置文件已排除在 Git 和分发包之外。没有该文件时仍兼容旧版目录联接。如果文件存在但指向无效位置，插件会停用可选资料库，原有四个技能和编辑器连接仍可用。

配置完成后重启 Harness。移动任一仓库或升级时替换了安装目录，请重新核对路径。

- **开发专题。** 让 [all-skills](skills/all-skills/SKILL.md) 查一个 UE 5.9 Gameplay 专题。资料库提供 106 个 UE 5.8 专题、125 个 UE 5.9 专题和 4 个通用专题。各来源保留原有许可。
- **已有录制。** 让 Harness 先列出 Insights 工具集，再提供已有的 `.utrace` 文件。独立 stdio 客户端通过 Windows 上的 `python` 或其他平台的 `python3` 运行资料库内的 `scripts/insights_mcp.py`。本机需要带 `UnrealInsightsMCP` 的兼容安装。可在启动 Harness 前设置 `UE_ENGINE_ROOT` 指定安装位置。编辑器可以关闭。若只出现 `insights_status`，请先看诊断。若没有该服务，请核对资料库路径和宿主 PATH 中的解释器。
- **引擎升级。** 让 [unreal-mcp](skills/unreal-mcp/SKILL.md) 核对发布说明、安装文件和已确认的运行中注册表。对应脚本为 `review_release.py`、`audit_engine.py` 和 `audit_registry.py`。发布说明也可用已保存的 HTML 核对。

### Harness 0.4 的连接日志

用内置 MCP 客户端连接 UE 5.8.4 时，自动协商先发送 `server/discover`。该版本会记录一次未知方法，随后客户端可以回退并正常调用。UE 5.9.0 在客户端退出约 30 秒后可能记录一次 `socket_send_failure`。测试中保持连接 35 秒后仍可继续读取。

用 `ListSkills` 和 `GetSkills` 核对实际调用结果。上述日志会影响无界面命令行测试的退出码，请同时检查引擎日志。若读取失败、连接期间持续报错或发生重连，请继续核对工程、端口和 MCP 状态。

## 编辑器侧配置（每个工程一次）

引擎提供 `ModelContextProtocol` 插件及编辑器工具集，本插件负责让 Harness 连接该服务。

1. 确认已启用 Unreal MCP，再启用 All Toolsets 或工程所需的独立工具集插件。编辑器提示重启时按提示操作。
2. 在编辑器偏好设置的 **Model Context Protocol → Auto Start Server** 中检查自动启动状态。UE 5.8 默认为关，UE 5.9.0 的引擎基础配置默认开启。也可在编辑器控制台运行 `ModelContextProtocol.StartServer [port]` 启动当前会话。两个版本各自的 `.ini` 节名见[接入说明](skills/unreal-mcp/references/setup.md)。
3. 默认端口为 `8000`。同时运行多个编辑器时，给每个工作区分配固定端口，再在 Harness 中选择相应端点。见[多编辑器配置](skills/unreal-mcp/references/setup.md#multiple-editors)。

## 端口配置

- **插件页表单（推荐）。** 端口与 URL 路径是 `unreal-engine-skills` 行的 volatile 配置。保存走 Harness
  设置传输（`settings.mutate` → `configEditor.edit`），host 半随即把 `unreal-mcp` 行的 `url` 同步为
  `http://127.0.0.1:<port><path>`，MCP 客户端重连，无需重启。同步会在保存设置（Loader 通告 volatile
  更新）和插件重载后运行，只在 url 实际不同时写入；保留当前显式配置（包括请求头、超时与重连策略），
  未覆盖的字段继承 bundle 默认值（`failOnStartupError`、300 秒工具超时、约 1 小时退避重连预算）。
  如果 Harness 版本不提供 volatile 更新通告，保存的端点会在下次重载或重启时生效。
- **输入范围。** 端口须为 1–65535 的整数；路径须以 `/` 开头，不含空格、反斜杠、查询参数或片段。
  RFC 3986 路径字符集以外的字符须使用百分号编码，例如 `/mcp%20endpoint`。表单与 host schema 均校验。
- **环境变量。** 启动 Harness 前设置 `UNREAL_MCP_URL=http://127.0.0.1:9999/mcp`。它是进程级变量
  （改完需重启），且优先级永远高于表单。
- **自定义 transport 保护。** 如果 `unreal-mcp` 行被改成 stdio 代理（`transport: stdio` 加
  `command`/`args`），端口同步不会触碰该行。
- **补丁条目的坑。** profile 补丁里同 `id` 的条目会**整体替换**行的配置而不是合并；手写补丁必须写全
  `serverName` / `transport` / `url`，只写 `url` 会导致 schema 校验失败、插件无法激活。优先用表单或
  环境变量。
- 同步实现依赖 `configEditor.edit()` 所在的 HMR 事务：它经 `hmr.executing.exit()` 逃逸嵌套事务检查，
  由 HMR 队列串行执行（`HMR transactions cannot be nested` 是设计约束，不是缺陷）。

## 验证

编辑器运行后，让智能体读取当前关卡。启用工具搜索时，智能体先列出工具集，再用当前编辑器提供的接口读取参数，通过 `call_tool` 执行只读查询。UE 5.8 提供 `describe_toolset`，UE 5.9.0 提供 `describe_toolsets` 和 `describe_tools`。最后核对返回的关卡是否属于目标工程。

## 查找当前工程的技能

可以对 Harness 说 **“帮我找这个工程的蓝图编辑工作流。”** 前三个技能来自 Epic 的 Claude Code 插件，第四个 `unreal-engine-workflows` 根据目标工程和引擎版本查找指引。配置资料库路径后，第五个技能 `all-skills` 提供开发专题。[查询入口](skills/unreal-engine-workflows/SKILL.md)

| 来源 | 适用版本 | 可用内容 |
| --- | --- | --- |
| Epic 官方 GitHub 的 Claude Code 插件 3.1.2（MIT），已适配 Harness | 5.8、5.9 | `unreal-mcp` 操作编辑器，`create-toolset` 辅助开发 C++ 或 Python 工具，`unreal-skill` 辅助编写编辑器 Agent Skill。[Epic 官方仓库](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin) |
| UE 引擎安装自带的工作流 | 两代共用 **21 项**，5.9 新增 **60 项**，合计 **81 项** | 共用项包括布料、Dataflow、蓝图及编辑器、Niagara 和 PCG。5.9 新增项包括构建与日志、Sequencer、AnimGenOffline、Kimodo、Mutable、UI、MetaSound、渲染、PCG Markdown 和 Wasm 等。两张随包清单逐项列出 ID、提供模块、相对 `Engine/` 的源码路径和原创桌面指引。[21 项共用清单](skills/unreal-engine-workflows/references/shared.csv) · [60 项新增清单](skills/unreal-engine-workflows/references/ue5.9.csv) |
| Unreal Canvas 与 Unreal Assistant | 5.9 | Canvas 1.1.0 提供扩展编写技能 `unrealcanvas-extension-author`。画布技能库使用 `list_skills`、`get_skill` 和 `resolve_skills`。编辑器操作走 `unreal-mcp`，Unreal Assistant 使用当前编辑器注册表。这些入口与 81 项引擎工作流分别统计。[Canvas 与 Assistant 指引](skills/unreal-engine-workflows/references/canvas-assistant.md) |

按 UE 5.9 系列查询时，清单涵盖多个构建。用 `--engine` 指向具体安装即可查看找到的文件数和 `[source missing]` 标记。实测 UE 5.8.4（CL 58902052）找到 21/21 项，UE 5.9.0（CL 61469031）找到 78/81 项，缺少 3 份 Wasm 指南。控件动画优先从 `EditorToolset` 读取，旧版可回退到 `WidgetAnimationToolset`。工程实际启用了哪些技能，以 `ListSkills` 返回为准。

**离线使用。** 告诉 Harness 目标 `.uproject`、引擎安装目录或明确的版本。查询入口会核对工程的数字版本关联、安装中的 `Engine/Build/Build.version` 和你指定的版本。版本未知或互相冲突时会停止。只给版本即可读随包指引，提供匹配安装后还可读取其中的 Python、Markdown 和 C++ 文本。Epic 引擎正文和资产保留在用户安装中。

**连接编辑器。** 在 Harness 插件页选中目标编辑器的端点。Harness 先核对响应的工程与引擎，再发现当前注册表的工具，通过 `ListSkills` 列出真实键，用返回的键调用 `GetSkills` 读取完整正文，包括蓝图和工程自定义技能。可用条目取决于工程启用的模块。切换编辑器或重新连接后，重新核对身份、工具参数和技能键。[连接与编辑器识别](skills/unreal-mcp/references/operations.md#identify-the-editor)

## 安全

本 bundle 给智能体对运行中编辑器的广泛实时访问，包括 `ProgrammaticToolset.execute_tool_script`
（在编辑器进程内执行任意 Python）。请按“让助手运行任意代码”同等对待。长 MCP 会话前提交或搁置改动，
事后检查差异。上游
[README](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin#security) 有完整的
威胁模型。

## 平台与验证边界

**1.3.1。** 测试覆盖显式路径、旧联接、缺失或无效配置及无库时的四技能注册。[桌面端隔离验证](test/harness-smoke.mjs)核对技能的资源目录和 Insights 进程是否使用同一个资料库根目录。

**1.3.0。** 使用 Desktop 0.4.0-rc.1 和 Harness 运行时 0.4.0-rc.2 的宿主模块进行[隔离验证](test/harness-smoke.mjs)，技能注册表加载五个技能，MCP 客户端发现四个独立 Insights 工具。运行时从 UE 5.8.4 和 5.9.0 读取蓝图技能正文，独立分析服务返回已有录制的帧统计。这些检查在桌面界面外执行。

在临时空工程中，Harness 0.2.2-rc.5 自带的 MCP 客户端成功读取 UE 5.8 的蓝图基础和 UE 5.9 的三项新增技能。UE 5.8 会将 `server/discover` 记为错误。客户端随后自动回退，实际读取成功，但命令行实例仍以 1 退出。[诊断方法](skills/unreal-mcp/references/operations.md#troubleshooting-matrix)

**1.2.0 历史验证。** Harness 运行时的技能工具已加载本包查询入口。DSH MCP 客户端分别在 UE 5.8.4（CL 58902052，临时空工程的编辑器命令行实例，4 个注册键）和 UE 5.9.0（CL 60738873，运行中的编辑器工程，87 个注册键）完成只读 `ListSkills` 和 `GetSkills`。两边都取得蓝图编辑完整正文，5.9 还取得日志排查和 PCG 图生成资产的正文。已逐项核对两套安装中的 21 和 78 条来源路径。全新 Harness profile 安装和桌面插件页点击流程仍待单独验收。[验证记录](Docs/CHANGELOG.md)

## 仓库结构

| 位置 | 作用 |
| --- | --- |
| [`package.json`](package.json) | 包清单：`dsh.bundle.patch`、`dsh.client`（浏览器半侧及其 `inject` 模块）、`exports["./client"]`、`engines.dsh` 兼容范围。 |
| [`cordis.patch.yml`](cordis.patch.yml) | 注册插件、编辑器 HTTP 客户端和可选的独立 Insights stdio 客户端。 |
| [`lib/index.js`](lib/index.js) | host 半：注册 `skills/` 下的技能、UE 工程检测与系统提示词上下文注入、volatile `Config`（`port` / `path`）、url 同步。 |
| [`lib/client.js`](lib/client.js) | 浏览器半：手写的 `__ModuleLoader__.load` bundle（无构建步骤），渲染 bundle 页端口表单与 `unreal-mcp` 行的“配置”入口。 |
| [`skills/`](skills/) | 五个技能入口（含共享资料库）、MCP 连接说明、分版本工作流清单与离线读取器。 |
| `locale/` | 插件本地化字典。 |
| [`Docs/publishing.md`](Docs/publishing.md) | 发布、npm 与插件市场上架步骤。 |
| [`LICENSE`](LICENSE)、[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) | 许可证与上游署名。 |

## 相关项目

- [EpicGames/unreal-engine-skills-for-claude-code-plugin](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin)
  —— 上游 Claude Code 插件（MIT），本仓库是它的移植版。
- [PeterTXPan/dsh-unreal-mcp](https://github.com/PeterTXPan/dsh-unreal-mcp) —— 另一个独立维护的
  DeepSeek Harness Unreal MCP bundle。本插件提供插件页端口表单、连接热切换、共享专题和独立 Insights。

## 开发

公开安装使用 `main`，同一份插件支持两代引擎。维护者本地的 `5.8` 与 `5.9` 分支用于对应系列的专项改动。

本插件直接以 JavaScript 分发。[仓库协作约定](AGENTS.md) · [变更记录](Docs/CHANGELOG.md) · [发布说明](Docs/publishing.md)

先执行 `pnpm install --frozen-lockfile --ignore-scripts`，再执行 `pnpm test`。测试使用 Node 内置运行器，
不会触发编译。CI 定义为在 Node 22、24 上运行相同检查；推送后仍需确认远端 CI 的实际结果。

在 Desktop 本机验证时，以 Node 模式（`ELECTRON_RUN_AS_NODE=1`）用 Desktop 的 Electron 可执行程序运行 `test/harness-smoke.mjs`，依次传入 Desktop 的 `resources` 目录和 profile 目录。需要 profile 链接到本仓库、资料库路径有效且已安装兼容的 Insights 程序。该脚本不调用模型、不打开编辑器、不写入 profile 设置。

## 许可

[MIT](LICENSE) © 2026 liuli-zsl。改编自上游的技能内容保留 Epic Games 的 MIT 声明，见
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。Unreal Engine 是 Epic Games, Inc. 的商标；本项目
为非官方项目，与 Epic Games 无从属关系，也未获其背书。
