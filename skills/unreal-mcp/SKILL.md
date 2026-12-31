---
name: unreal-mcp
description: "Use for independent Unreal Insights or .utrace analysis, engine upgrades, tool discovery, live Unreal Editor actions and editor Python over MCP. Concrete triggers: run editor Python via execute_python, spawn/move/duplicate/transform actors in a level, open a `.uproject`, add things around a PlayerStart, create or edit a Blueprint/Widget/Material/Niagara/Control Rig/Sequencer/Behavior Tree/GAS ability, read or write properties on actors (e.g. `bIsLocked` on `BP_DoorActor`), Live Coding recompile after editing C++ (`AActor`, `UMyComponent::Method`, `UPROPERTY`), or modify Static/Skeletal Mesh assets. Treat as Unreal context even without the word \"Unreal\": asset prefixes `BP_`, `WBP_`, `M_`, `MI_`, `NS_`, `CR_`, `SK_`, `SM_`, `ABP_`; UE C++ types/macros; `.uproject`; Content Browser; Outliner; PlayerStart; \"in my game\" plus UE signals. Skip for: pure conceptual/docs questions, Unity, Godot, or unrelated uses of \"blueprint\"/\"sequencer\"/\"widget\"."
---

# Unreal MCP

## Choose the connection

For the shared references and scripts in this section, read `../all-skills/library.json` relative to this skill and resolve the paths below against its absolute `root`. If that file is absent, legacy installations may have directory links under `../all-skills/`. The live editor instructions use this skill's own directory and require no shared library.

- For an existing `.utrace`, a PICO headset recording, CSV counters or a frame-time investigation, start with `references/unreal-mcp/insights.md`. Harness exposes the independent `mcp__unreal-insights__` namespace over stdio. Call its `list_toolsets` and `describe_toolset` before using `trace_open` and `call_tool`. Verify the platform, channels and time range. Never start a recording without authorization. An existing trace can be analyzed with the editor closed.
- When comparing engine versions or tracking down a missing tool, follow `references/unreal-mcp/discovery.md`. Use `scripts/review_release.py` for official changes, `scripts/audit_engine.py` for installed capabilities, and `scripts/audit_registry.py` for the confirmed live registry. Confirm the endpoint first and keep private inventory data local.
- For a client without the stdio row, see `references/client.md`. If the library is missing, follow the bundle README to configure its path.

## Live editor

Use the `unreal-mcp` MCP server to reach the intended Unreal Editor. The server exposes hundreds of tools across 30+ toolsets (actors, blueprints, materials, Niagara, Sequencer, Control Rigs, GAS, automation tests, Live Coding, and more) registered through Unreal's `ToolsetRegistry`. Use it to inspect and mutate live editor state instead of telling the user to do it manually.

You don't need to memorize tool names. The flow below has you discover them on demand.

Harness creates a separate `mcp__unreal-mcp__` client for each agent. In the default automatic mode, call `ue_status` first. Compare the full project file or directory to the current worktree, then check the URL, instance ID, process ID and editor version when available. For a single project, omit `project`. If the session root contains multiple descriptors, pass the intended absolute project file to each router call. Use `instance_id` to disambiguate multiple verified instances of the same project. On any mismatch, stop editor operations. Never try a different session, a remembered port, a Canvas URL or a global fallback.

If native tools were missing when the session started, use `ue_list_tools` to list them, or supply `name` for one exact schema. Invoke `ue_call_tool` with that native `name` and its `arguments`. For example, a grouped call targets `name: "call_tool"` with `toolset_name`, `tool_name` and the inner `arguments` under the outer `arguments`. If a call fails, recheck `ue_status` and inspect state before considering another write.

In explicitly selected manual mode, verify the configured endpoint through a read-only project check before editing. This mode can use a custom stdio proxy. Follow [setup](references/setup.md) for either connection mode.

## Discover and call a tool

Inspect the tools advertised by the current Harness connection. The names below omit the `mcp__unreal-mcp__` prefix. In tool-search mode, call `list_toolsets` to find the registered toolset name. Use the discovery tool that this connection offers:

| Advertised tool | How to read a schema |
| --- | --- |
| `describe_toolset` (UE 5.8) | Pass `toolset_name` as one registered name. The response includes the tool schemas. |
| `describe_toolsets` (UE 5.9.0) | Pass `toolset_names` as an array of registered names. Set `include_schemas: true` when you need parameter types. |
| `describe_tools` (UE 5.9.0) | For specific tools, pass `tool_names` as an array of fully qualified names, e.g. `ToolsetRegistry.AgentSkillToolset.ListSkills` if advertised. |

Then invoke `call_tool` with the exact registered `toolset_name`, the short `tool_name` and an `arguments` object matching the schema. For example, if listed, call `ToolsetRegistry.AgentSkillToolset` / `ListSkills` with `{}`. Omit the toolset name only for top-level tools. Recursive dispatch of `call_tool` is rejected. If the server exposes domain tools directly (tool search disabled), use their advertised handles and input schemas.

Missing tools do not prove that the editor is stopped. Check the session workspace and follow `references/operations.md`. A proxy can stay connected while Unreal is unavailable, and a client can keep a stale catalog after recovery. `unreal_mcp_status` reports the proxy's session state, not current reachability. Verify recovery with a read-only Unreal tool call. For first-time configuration, follow `references/setup.md`.

## Editor Python

Before using `execute_python`, read [Python with Unreal MCP](references/python-agents.md). Check the provider and its schema first. For the UE 5.9 runner, call `read_me` once per conversation and look up APIs with `search_symbols` and `get_symbol`. Review the script and all nested calls against the authorized scope.

## Safety rules

Follow these rules to protect live editor state.

- **Save first, then save again.** Tell the user to save the project (or call `AssetTools` save APIs) before any bulk change, and again after. MCP edits are not always undoable, especially across compilation boundaries. Treat anything that touches multiple assets as a destructive operation that needs a recovery point.
- **Wait for compilation.** If C++ or shader compilation is in flight, wait for it before issuing dependent calls. Start a build or `LiveCodingToolset.CompileLiveCoding` only with the user's authorization. For an authorized Live Coding run, wait for its result and read the compiler diagnostics.
- **Control concurrent calls.** MCP accepts concurrent requests and handles dispatch synchronization. Asynchronous tools can overlap, and request order does not guarantee execution or completion order. Serialize dependent calls and mutations that can affect the same asset or editor state. Use parallel calls only for independent work when the tools support safe overlap. Multiple agents can use one editor, but their conflicting changes can cause adverse effects.
- **Always check the result.** Blueprint compilation, widget creation, material edits: many tools return a status that flips between success and failure with no exception thrown on the wire. Read the response before moving on. Treat anything that isn't an explicit success as a stop.
- **Mind PIE.** Editor-only tools (asset creation in particular) behave differently while Play-in-Editor is active. If a result looks wrong, check whether PIE is running and stop it if so.

## Project skills

A project or plugin can register **Agent Skills**: named bundles of instructions that capture workflow knowledge the agent wouldn't otherwise have (a project's naming conventions, folder layout, required setup steps, or the canonical sequence for a multi-step task). These are separate from the toolsets themselves and are reached through the agent skill toolset (`AgentSkillToolset`), not through `list_toolsets`.

Check for them the same way you discover tools, and do it whenever you start unfamiliar work in a project rather than just once:

1. Identify the responding project and engine using the [editor identification steps](references/operations.md#identify-the-editor). After switching projects, endpoints or editor instances, discard previously discovered keys and schemas. Stop if the responding target conflicts with the intended one.
2. Call `AgentSkillToolset.ListSkills` using the dispatch mode above. Match the descriptions, then pass the exact key returned by this project to `AgentSkillToolset.GetSkills` using its advertised schema. Use the returned instructions within the scope of the user's request.
3. If nothing matches, fall back to the tool-discovery flow above.

A relevant project skill's instructions take precedence over your generic defaults: it exists precisely because the project's way of doing something differs from the obvious one. (Authoring or editing these skills is a separate task covered by the `unreal-skill` companion skill below.)

## Reference files

- `references/setup.md`: first-time MCP server setup, Harness connection configuration, and optional proxy installation.
- `references/operations.md`: console commands, settings, proxy recovery, and troubleshooting for missing tools or failed calls.

## Companion skills

- **`all-skills`** provides versioned development references and cross-version topics when the shared library is configured.
- **`unreal-engine-workflows`** finds UE 5.8 or 5.9 engine workflows, their installed sources and the UE 5.9 Canvas routes. Use it to check version applicability or to read guidance without an editor.
- **`create-toolset`**: use when authoring a new toolset or adding tools to an existing one. Covers design principles, C++ and Python conventions, registration, error handling, and testing.
- **`unreal-skill`**: use when creating, updating, or reviewing an Agent Skill. Covers what makes a good skill and how to structure one.
