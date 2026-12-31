# Unreal Engine Plugin for DeepSeek Harness

English | [中文](README.zh.md)

Connect DeepSeek Harness to Unreal Editor to read the open level and work with actors, assets and editor toolsets.
Version **1.4.0** supports UE 5.8 and 5.9. [Set the shared library path](#set-the-shared-library-path) for automatic editor discovery by worktree, 235 development topics, upgrade checks and independent Unreal Insights analysis.

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [Epic's original plugin](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin)

[Run editor Python with AI agents](skills/unreal-mcp/references/python-agents.md). Check the engine version with a read-only script, then choose the matching toolset registration and test workflow.

## Install

Use DeepSeek Harness `>=0.2.0-rc.2 <0.5.0-0` and an editor build that includes Unreal MCP and the toolsets you need. [Package manifest](package.json) · [Engine versions checked](#status-and-verification-boundary)

The catalog and GitHub use `dsh-unreal-engine-plugin`. Harness still loads the package as `dsh-unreal-engine-skills`. Existing installations keep the package ID and saved manual endpoint.

### From the plugin market

1. Open **Discover** in `dshmarket` and install [dsh-unreal-engine-plugin](https://awesome-dsh-plugin.com/p/liuli-zsl/dsh-unreal-engine-plugin/) by `liuli-zsl`. If it is missing from your results, [install from GitHub](#from-github). Both routes use the public `main` branch.
2. Open the target Unreal project. Enable Unreal MCP and All Toolsets (or the individual toolsets you need) and restart the editor if prompted. If the MCP server is stopped, run `ModelContextProtocol.StartServer` in the editor console. [Editor setup](#editor-setup-once-per-project)
3. [Link the library](#set-the-shared-library-path) and restart Harness. Open a conversation in the project directory. If your editor lacks instance metadata, choose [manual mode](#port-configuration). Ask **“Use Unreal MCP to read the name of the current level.”** Compare the returned name with the level open in that editor. [Connection checks](#verify)

Existing GitHub installs can check for updates in `dshmarket`. For installation or connection problems, contact the maintainer, `liuli-zsl`, through [GitHub Issues](https://github.com/liuli-zsl/dsh-unreal-engine-plugin/issues).

### From GitHub

```sh
dsh plugin --profile web add github:liuli-zsl/dsh-unreal-engine-plugin
```

The command above targets `dsh web`. On the official Desktop app, prefer the app's **Plugins**
page and enter the GitHub source there. Command-line management of `desktop` requires the command
installed by Desktop, an initialized profile, and fully quitting the app first; the npm CLI cannot
manage that profile. See the [official CLI reference](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/README.md).
The [bundle patch](cordis.patch.yml) registers this package as `unreal-engine-skills`. Each agent gets its own `unreal-mcp` connection. The optional trace service `unreal-insights` runs independently.

### From a local checkout (development)

For local development, point Harness at the checkout with `link:<absolute-plugin-directory>`. From the repository root, first run `pnpm install --frozen-lockfile` so the host can load `@deepseek-ai/schemastery`. In Desktop, enter the link in the plugin manager. For a web profile, use the CLI with the actual absolute path.

```sh
dsh plugin --profile web add "link:<absolute-plugin-directory>"
```

If the profile already uses this link, leave it in place. The package manager may expose the source as a directory junction under `node_modules` on Windows.

### Set the shared library path

Use a single trusted checkout of [unreal-engine-skills-library](https://github.com/liuli-zsl/unreal-engine-skills-library) whose `Tools/link_plugin.py` writes `library.json`. Leave the standalone skill unregistered to avoid duplicate entries. From the installed bundle directory containing `package.json` and `skills/`, run the following with Python 3.11+ and the actual library path. Use `python3` on macOS or Linux.

```sh
python -B "<library>/Tools/link_plugin.py" .
python -B "<library>/Tools/link_plugin.py" . --check
```

The tool records the library's absolute root in `skills/all-skills/library.json`. The plugin reads references and scripts directly from that checkout. Git and the distribution package exclude this machine-specific file. A previous installation with directory links still works when the file is absent. If the file exists but is invalid, the plugin leaves the optional library disabled. The four core skills and explicit manual mode remain available. Automatic discovery requires `scripts/ue_mcp_router.py`.

Restart Harness after setup. Recheck the path after moving either checkout or replacing a package during an upgrade.

- **References.** Ask for a UE 5.9 Gameplay topic using [all-skills](skills/all-skills/SKILL.md). The library supplies 106 UE 5.8 topics, 125 UE 5.9 topics and four shared topics. Individual sources retain their own licenses.
- **Recorded traces.** Ask for the available Insights toolsets, then provide an existing `.utrace`. The independent stdio client runs `scripts/insights_mcp.py` from the library with `python` on Windows or `python3` elsewhere. A compatible installation containing `UnrealInsightsMCP` is required. Set `UE_ENGINE_ROOT` before launching Harness to choose it. The editor can stay closed. If only `insights_status` appears, read its diagnostic. If the row is absent, verify the library path and the interpreter on the host's PATH.
- **Engine upgrades.** Ask the [unreal-mcp skill](skills/unreal-mcp/SKILL.md) to compare release notes, installed engine files and the confirmed live registry. The library scripts are `review_release.py`, `audit_engine.py` and `audit_registry.py`. The release check also accepts saved HTML.

### Connection logs on Harness 0.4

In manual HTTP mode the bundled MCP client sends `server/discover` during automatic negotiation. UE 5.8.4 logs an unknown method before the client falls back successfully. UE 5.9.0 may log `socket_send_failure` about 30 seconds after the client disconnects. With the connection held open for 35 seconds, a second read succeeded.

Check the results of `ListSkills` and `GetSkills` alongside the editor logs. These messages can cause a commandlet to exit with code 1. If a read fails, errors continue during an active session or the client keeps reconnecting, check the project, port and MCP status.

## Editor setup (once per project)

The engine supplies the `ModelContextProtocol` plugin and editor toolsets. The bundle connects Harness to that server.

1. Check that Unreal MCP is enabled and enable All Toolsets (or the individual toolset plugins you need). Restart the editor if prompted.
2. In Editor Preferences, check **Model Context Protocol → Auto Start Server**. Stock UE 5.8 defaults to off. The UE 5.9.0 base configuration enables it. To start it for this session, run `ModelContextProtocol.StartServer [port]` in the editor console. The [setup guide](skills/unreal-mcp/references/setup.md) lists the `.ini` section for each version.
3. Each active editor needs a free port. The [multiple editors guide](skills/unreal-mcp/references/setup.md#multiple-editors) shows how to start an authorized session on a free port. Automatic discovery can identify an existing listener. It cannot start a second server on an occupied port.

## Port configuration

- **Automatic by project** is the default. Open each Harness conversation inside its own worktree. The plugin uses the session's working directory to find the nearest `.uproject` and starts a separate `scripts/ue_mcp_router.py` over stdio. It reads that project's logs and settings and checks Unreal's instance metadata. Identically named worktrees can share a Harness profile. The old `unreal-mcp` row is a disabled template for manual mode. Leave it disabled.
- **Check the target.** Run `mcp__unreal-mcp__ue_status` to verify the full project path, URL, process and instance. Use `ue_list_tools` and `ue_call_tool` if the editor tools were unavailable when the session opened. If a workspace has several project files, supply the intended absolute file as `project`. When the workspace has a single project, open a different session to target another worktree.
- **Manual endpoint.** In **Plugins → Unreal Engine Plugin for DeepSeek Harness**, choose **Manual endpoint** and save. All sessions use the chosen destination. Existing port and path values are preserved. The default is `http://127.0.0.1:8000/mcp`. Set `UNREAL_MCP_URL` before starting Harness to override those values for HTTP in manual mode. Existing custom stdio configurations remain available in manual mode. Saving the settings reconnects live agents on Harness 0.4. Restart Harness after installing or upgrading.
- **Requirements.** Automatic mode needs a [linked shared library](#set-the-shared-library-path), Python 3.11+, a Harness build with scoped MCP clients and an editor reporting its project, instance and process IDs. Missing or conflicting information stops automatic routing. Use manual mode explicitly for older builds without this metadata. Verify that the selected endpoint belongs to the intended editor before using it.

## Verify

With the editor running, ask the agent to read the current level. With tool search enabled it lists toolsets, reads the tool schema using the discovery tools advertised by the editor, and invokes the read-only tool through `call_tool`. UE 5.8 provides `describe_toolset`. UE 5.9.0 provides `describe_toolsets` and `describe_tools`. Confirm the level belongs to the intended project.

## Find skills for your project

Ask Harness **“Find the Blueprint editing workflow for this project.”** Three skills come from Epic's Claude Code plugin. The fourth, `unreal-engine-workflows`, selects engine guidance for your target. Setting the library path enables the fifth, `all-skills`, for development references. [Lookup instructions](skills/unreal-engine-workflows/SKILL.md)

| Source | UE version | What you can use |
| --- | --- | --- |
| Epic's official Claude Code plugin 3.1.2 (MIT), adapted for Harness | 5.8 and 5.9 | `unreal-mcp` operates the editor, `create-toolset` helps develop C++ or Python tools, and `unreal-skill` helps author editor Agent Skills. [Epic repository](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin) |
| Workflows in the UE engine installation | 5.8 and 5.9 share **21**. 5.9 adds **60**, for **81** total. | The shared set covers cloth, Dataflow, Blueprint/editor tasks, Niagara and PCG. Additions include build and log analysis, Sequencer, AnimGenOffline, Kimodo, Mutable, UI, MetaSound, rendering, PCG Markdown and Wasm. Both shipped catalogues list every ID, provider module, path relative to `Engine/` and original desktop guidance. [21 shared entries](skills/unreal-engine-workflows/references/shared.csv) · [60 additions](skills/unreal-engine-workflows/references/ue5.9.csv) |
| Unreal Canvas and Unreal Assistant | 5.9 | Canvas 1.1.0 supplies `unrealcanvas-extension-author`. Query the canvas library with `list_skills`, `get_skill` and `resolve_skills`. Editor operations use `unreal-mcp`. Unreal Assistant uses that editor's registry. These integrations are counted separately from the 81 workflows. [Canvas and Assistant](skills/unreal-engine-workflows/references/canvas-assistant.md) |

The UE 5.9 catalog spans multiple builds. Pass `--engine` to count files in a specific installation and flag absent entries with `[source missing]`. We found 21/21 files on UE 5.8.4 (CL 58902052) and 78/81 on UE 5.9.0 (CL 61469031), where the three Wasm guides were absent. Widget animation resolves to `EditorToolset` first and falls back to `WidgetAnimationToolset` on older builds. Use `ListSkills` to check what the project exposes.

**Offline.** Give Harness the target `.uproject`, engine installation or explicit version. The lookup checks a numeric project association and the installation's `Engine/Build/Build.version` against any version you supply. Unknown versions and conflicting evidence stop selection. With just a version you can read the packaged guidance. With a matching installation you can also read the referenced Python, Markdown and C++ text. Epic's engine text and assets stay in that installation.

**Online.** Open the project in Harness and check `ue_status` in automatic mode. Harness identifies the responding project and engine, discovers the advertised registry tools, calls `ListSkills` and passes a returned key to `GetSkills` for full instructions, including Blueprint and project-defined skills. Available entries depend on the project's enabled modules. Switching editors or reconnecting requires fresh identification, schemas and keys. [Connection and identity](skills/unreal-mcp/references/operations.md#identify-the-editor)

## Security

The bundle gives an agent broad live access to a running editor, including
`ProgrammaticToolset.execute_tool_script` (arbitrary Python inside the editor process). Treat it
like "letting an assistant run arbitrary code". Commit or shelve before long MCP sessions and
review the diff afterwards. The upstream
[README](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin#security) has the
full threat model.

## Status and verification boundary

**1.4.0.** The [routing smoke test](test/router-smoke.mjs) used Harness 0.4.0-rc.2 runtime modules in isolation. Two agent scopes reached two same-named UE 5.9 projects. Each returned its own project path, URL, process and instance IDs and the current level. The test rejected an attempt to use the other session's tool or project path. Simulated servers covered switching to manual mode and back. Desktop form interaction and automatic routing on UE 5.8 remain unverified.

**1.3.1.** The tests cover explicit paths, legacy links, missing or malformed configuration and registration of the four core skills without the library. The [Desktop smoke test](test/harness-smoke.mjs) checks that the skill resource directory and the Insights process agree on the library root.

**1.3.0.** The [isolated smoke test](test/harness-smoke.mjs) ran with Desktop 0.4.0-rc.1 and Harness runtime 0.4.0-rc.2. The registry loaded five skills and the MCP client discovered four standalone Insights tools. The runtime read Blueprint Basics on UE 5.8.4 and 5.9.0, and the independent analysis service returned frame statistics from an existing trace. These tests used the bundled host modules outside the desktop UI.

In isolated projects, the MCP client bundled with Harness 0.2.2-rc.5 read Blueprint Basics on UE 5.8 and all three new workflows on UE 5.9. UE 5.8 logs a `server/discover` error. The client falls back successfully, but the commandlet still exits with code 1. [Troubleshooting](skills/unreal-mcp/references/operations.md#troubleshooting-matrix)

**Earlier checks (1.2.0).** The Harness runtime skill tool loaded the packaged lookup. The DSH MCP client then called `ListSkills` and `GetSkills` against UE 5.8.4 (CL 58902052, a minimal editor commandlet project, 4 registered keys) and UE 5.9.0 (CL 60738873, a running editor project, 87 keys). Both returned complete Blueprint guidance. The 5.9 editor also returned the log-triage and PCG graph-generation instructions. All 21 and 78 source paths were checked in their respective installations. Clean-profile installation and the desktop Plugins-page click-through were outside that check. [Verification record](Docs/CHANGELOG.md)

## Repository layout

| Path | Purpose |
| --- | --- |
| [`package.json`](package.json) | Package manifest: `dsh.bundle.patch`, `dsh.client` (browser half and its `inject` modules), `exports["./client"]`, and the `engines.dsh` compatibility range. |
| [`cordis.patch.yml`](cordis.patch.yml) | Bundle, inactive manual configuration template and optional standalone Insights stdio client. |
| [`lib/index.js`](lib/index.js) | Host half: skill registration from `skills/`, Unreal project detection and system-prompt context injection, volatile connection settings and one editor client per agent. |
| [`lib/client.js`](lib/client.js) | Browser half: a hand-written `__ModuleLoader__.load` bundle (no build step) rendering the mode and manual endpoint form on the bundle page and the "Configure" entry on the `unreal-mcp` row. |
| [`skills/`](skills/) | Five skill entries, including the shared library entry, MCP connection guides, versioned catalogs and the offline reader. |
| `locale/` | Localization dictionaries. |
| [`Docs/publishing.md`](Docs/publishing.md) | Release, npm and plugin-market submission steps. |
| [`LICENSE`](LICENSE), [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) | License and upstream attribution. |

## Related projects

- [EpicGames/unreal-engine-skills-for-claude-code-plugin](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin)
  — the upstream Claude Code plugin (MIT). This repository is a port of it.
- [PeterTXPan/dsh-unreal-mcp](https://github.com/PeterTXPan/dsh-unreal-mcp) — another unofficial
  DeepSeek Harness bundle for the Unreal MCP server, independently maintained. This project
  supports per-project routing, manual endpoints, shared references and standalone Insights.

## Development

Public installs use `main`, which supports both engine series in one package. The maintainer's local `5.8` and `5.9` branches are available for changes specific to those lines.

The bundle ships as JavaScript. [Repository conventions](AGENTS.md) · [Changelog](Docs/CHANGELOG.md) · [Publishing guide](Docs/publishing.md)

Run `pnpm install --frozen-lockfile --ignore-scripts`, then `pnpm test`. The tests use Node's built-in
runner and do not compile code. The CI workflow runs the same checks on Node 22 and 24; its remote
result must be checked after pushing.

For a local Desktop installation, run `test/harness-smoke.mjs` using Desktop's Electron executable in Node mode (`ELECTRON_RUN_AS_NODE=1`). Pass the Desktop `resources` directory and the profile directory as two arguments. It requires a profile linked to this checkout, a configured library path and a compatible Insights installation. It runs no model turns, opens no editor and writes no profile settings.

With the same runtime, pass only the `resources` directory to `test/router-smoke.mjs` for two temporary simulated editors. To verify authorized live editors, also pass two JSON manifests from the shared router’s `--launch` mode. This performs read-only status and current-level queries.

## License

[MIT](LICENSE) © 2026 liuli-zsl. Adapted skill material retains Epic Games' MIT notice; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Unreal Engine is a trademark of Epic Games, Inc.
This project is unofficial and is not affiliated with or endorsed by Epic Games.
