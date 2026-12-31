# First-Time MCP Server Setup

Read this for first-time MCP configuration or optional proxy installation. Steps 1-2 configure the Unreal side. Step 3 explains the DeepSeek Harness connection (already wired by the `dsh-unreal-engine-skills` plugin). Step 4 adds a proxy that keeps the client session open while Unreal is unavailable.

The goal is three things:
1. Enable the `ModelContextProtocol` and `AllToolsets` plugins in the project.
2. Check the server startup settings for the target engine.
3. Confirm the Harness `unreal-mcp` connection reaches the editor.

Check the effective settings first. Confirm the target project before changing its plugin configuration.

## 1. Enable the plugins in the `.uproject`

First confirm that this engine build contains both plugins; this Harness package does not install
engine plugins or make an older engine support these APIs.

UE 5.8 ships `ModelContextProtocol` disabled by default. UE 5.9.0 ships it enabled. Check the project's effective plugin settings. Enable `AllToolsets` for the full tool catalog or enable the individual toolset plugins you need. For the full catalog, merge these entries into the project's existing `Plugins` array and preserve other entries:

```json
{
  "Plugins": [
    { "Name": "ModelContextProtocol", "Enabled": true },
    { "Name": "AllToolsets", "Enabled": true }
  ]
}
```

Restart the editor if prompted after changing its plugins.

## 2. Enable auto-start

In Editor Preferences, open **Model Context Protocol** and check **Auto Start Server**. UE 5.8 defaults to off. UE 5.9.0 enables it in the engine's base editor configuration. The project or user can override that value. To start the server for one session, run `ModelContextProtocol.StartServer [port]` in the editor console.

For a persistent override, use `<Project>/Saved/Config/<Platform>Editor/EditorPerProjectUserSettings.ini`. Choose the section for your engine:

| Engine | Section |
| --- | --- |
| UE 5.8 | `[/Script/ModelContextProtocolEngine.ModelContextProtocolSettings]` |
| UE 5.9.0 | `[/Script/ModelContextProtocol.ModelContextProtocolSettings]` |

Under that section, set `bAutoStartServer=True` to enable startup. The default endpoint uses `ServerPortNumber=8000` and `ServerUrlPath=/mcp`. Override the port or path there when needed.

A command-line alternative also works: pass `-ModelContextProtocolStartServer` (and optionally `-ModelContextProtocolPort=<port>`) to the editor. Prefer the `.ini` because it's persistent.

## 3. The Harness connection

**Automatic by project** is the default. Link a trusted checkout of the Unreal Engine Skills Library containing `scripts/ue_mcp_router.py`. In the installed plugin directory, run `python -B "<library>/Tools/link_plugin.py" .` and repeat with `--check`. Restart Harness and start each conversation in the intended worktree or a subdirectory. The plugin uses that agent's `session.header.cwd` to locate its project. Each agent runs an independent stdio client with Python 3.11+ (`python` on Windows, `python3` elsewhere).

Run `mcp__unreal-mcp__ue_status` before accessing editor tools. The router reads the project's startup logs and editor settings and compares the editor's project, instance ID and PID. If the workspace has multiple project files or only an engine marker, supply the intended absolute `project` on every router call. An unrelated workspace has no automatic client. A missing library, missing instance metadata or an ambiguous target cannot activate a saved manual URL. For older editors without instance metadata, choose manual mode explicitly.

**Manual endpoint** is available on the plugin's settings page. All agents use the same configured destination. The HTTP default is `http://127.0.0.1:8000/mcp`. Only manual HTTP mode honors `UNREAL_MCP_URL` over the saved port and path. Keep the legacy `unreal-mcp` template group disabled. The plugin reads its existing transport, headers, timeout and reconnect settings when mounting a client. Saving mode, port or path rebinds agents on Harness 0.4. Reload Harness if older hosts do not announce settings changes.

Use an integer port from 1 to 65535 and a path starting with `/` (default `/mcp`). Query strings, fragments, spaces and backslashes are rejected. Percent-encode other non-path characters.

### Independent Unreal Insights

The optional `unreal-insights` row reads the absolute library root from the installed plugin's `skills/all-skills/library.json`. It launches `scripts/insights_mcp.py` from that root using Python 3.11+. Older installations without the JSON file can still use the directory links. It communicates over stdio independently of `unreal-mcp`, the port form and `UNREAL_MCP_URL`. If the script was absent at startup, configure the library path and restart Harness. Set `UE_ENGINE_ROOT` before launch to select an installation with UnrealInsightsMCP. If only `insights_status` is available, read its diagnostic before proceeding. No editor, project change or new recording is needed for an existing trace.

## 4. Optional: install the proxy

Select manual mode for this option if you want the client session to survive editor shutdown and startup. The editor must still run for live tool calls.

Check whether your engine includes `Engine/Plugins/Experimental/ModelContextProtocol/Extras/Proxy`. If it is absent, keep the direct HTTP setup.

Choose the binary for the operating system where the MCP client runs:

| Platform | Binary under `Extras/Proxy` |
|---|---|
| Windows x64 | `Bin/Win64/unreal_mcp_proxy.exe` |
| macOS arm64 | `Bin/Mac/unreal_mcp_proxy` |
| Linux x64 | `Bin/Linux/unreal_mcp_proxy` |
| Linux arm64 | `Bin/LinuxArm64/unreal_mcp_proxy` |

The proxy is a stdio MCP server: replace the `unreal-mcp` row's `transport`/`url` with `transport: stdio`, `command: <proxy binary path>`, and `args: ["--mcp-json", "<path to a generated .mcp.json>"]` (run `ModelContextProtocol.GenerateClientConfig ClaudeCode` in the editor console once to produce that file). The `@deepseek-ai/dsh-mcp-client` row schema accepts `command`, `args`, `env`, and `cwd` for stdio servers. Configure one Unreal connection, not both the proxy and a duplicate direct HTTP connection.

The proxy stores catalogs in the operating system's user cache directory. Scope includes configuration path, proxy binary path, engine build identity, and client protocol version. It does not supply a fixed Unreal tool catalog. See the engine's `Extras/Proxy/README.md` for cache behavior and transport limits in your build.

## Multiple editors

Each editor must listen on a different free port. Existing editors can keep their ports. When authorized to start a new editor, the shared library can choose a free loopback port for that launch and verify the resulting process. Run:

```sh
python -B "<library>/scripts/ue_mcp_router.py" --project "<absolute-file.uproject>" --launch "<absolute-UnrealEditor-executable>"
```

Alternatively set `ServerPortNumber` per project or use `-ModelContextProtocolStartServer -ModelContextProtocolPort=<free-port>` on launch. If the second editor cannot listen, fix the port conflict first. Avoid changing the global manual setting to work around it.

In automatic mode use separate worktree conversations in the same profile. In manual mode use a separate profile for each concurrent destination. [Identify the editor](operations.md#identify-the-editor) before editing assets.

## Verifying

With the editor running and its MCP server started:

- The Output Log shows MCP server startup messages.
- With tool search enabled, `list_toolsets` succeeds, the advertised discovery tool returns a schema, and a read-only `call_tool` operation returns the expected project or level. With tool search disabled, use the advertised read-only tool directly.
- In automatic mode `ue_status` reports a verified matching project and `ue_list_tools` returns the editor catalog.

A connected proxy or visible cached tools do not prove that Unreal is reachable. Confirm with a successful read-only Unreal tool call.

If any of these fail, see `operations.md` for recovery commands.
