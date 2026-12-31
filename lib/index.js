/**
 * dsh-unreal-engine-skills — DeepSeek Harness port of Epic Games'
 * "Unreal Engine Skills for Claude Code" plugin (MIT).
 *
 * Upstream: https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin
 *
 * What this bundle provides:
 *   1. Runtime skills. The skills/ directory's SKILL.md files are parsed at
 *      apply() and registered with the Host `skills` service: three Epic
 *      client skills, the version-aware unreal-engine-workflows and the shared
 *      all-skills reference index. Its resourceBase points to the library.
 *   2. Agent-scoped MCP connections and an optional independent trace client.
 *   3. Unreal project context (port of the upstream SessionStart hook).
 *      A dynamic system-prompt runtime context walks up from the session's
 *      working directory; when it finds an Unreal project it injects a short
 *      UE-convention note with the current workspace's target hints.
 */

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import z from '@deepseek-ai/schemastery'
import resolveLibrary from './library.cjs'
import { resolveTarget } from '../skills/unreal-engine-workflows/scripts/workflows.mjs'

export const name = 'unreal-engine-skills'

// RFC 3986 path characters and percent escapes; require the actual end of input.
const MCP_PATH_PATTERN = /^\/(?:[A-Za-z0-9._~!$&'()*+,;=:@/-]|%[0-9A-Fa-f]{2})*(?![\s\S])/

/**
 * Live-editable connection settings. `volatile()` marks the fields the
 * settings framework projects into a form; the browser half of this bundle
 * renders that form on the Plugins page (`plugins.bundle.config` slot).
 */
export const Config = z.object({
  mode: z.string().pattern(/^(?:auto|manual)(?![\s\S])/).volatile().default('auto'),
  port: z.number().min(1).max(65535).step(1).volatile().default(8000),
  path: z.string().pattern(MCP_PATH_PATTERN).volatile().default('/mcp'),
})

const pluginDir = dirname(fileURLToPath(import.meta.url))
const skillsRoot = join(pluginDir, '..', 'skills')

/** Order after the core runtime contexts (SANDBOX 110 / APPROVAL 115 / SUBAGENT 120). */
const UNREAL_CONTEXT_NAME = 'unreal-engine-project'
const UNREAL_CONTEXT_ORDER = 130

// ---------------------------------------------------------------------------
// SKILL.md frontmatter parsing (minimal single-line YAML subset: name + description)
// ---------------------------------------------------------------------------

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/

function parseFrontmatter(source) {
  const match = FRONTMATTER.exec(source)
  if (match === null) return undefined
  const data = {}
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(':')
    if (colon === -1) continue
    const key = line.slice(0, colon).trim()
    let value = line.slice(colon + 1).trim()
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    } else if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1)
    }
    data[key] = value
  }
  return { data, body: source.slice(match[0].length).trim() }
}

// ---------------------------------------------------------------------------
// Skill registration
// ---------------------------------------------------------------------------

function registerSkills(ctx, library) {
  const skills = ctx.get('skills')
  if (skills === undefined || typeof skills.register !== 'function') {
    ctx.logger?.warn?.('dsh-unreal-engine-skills: skills service unavailable — skills not registered')
    return
  }

  let entries
  try {
    entries = readdirSync(skillsRoot, { withFileTypes: true })
  } catch (error) {
    ctx.logger?.warn?.(`dsh-unreal-engine-skills: cannot read skills directory ${skillsRoot}: ${String(error)}`)
    return
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const skillDir = join(skillsRoot, entry.name)
    if (entry.name === 'all-skills' && !library.root) {
      ctx.logger?.info?.('dsh-unreal-engine-skills: library unavailable. Run Tools/link_plugin.py from the library with the plugin root, then restart Harness.')
      continue
    }
    const skillFile = join(skillDir, 'SKILL.md')
    let source
    try {
      source = readFileSync(skillFile, 'utf8')
    } catch (error) {
      ctx.logger?.warn?.(`dsh-unreal-engine-skills: cannot read ${skillFile}: ${String(error)}`)
      continue
    }
    const parsed = parseFrontmatter(source)
    if (parsed === undefined) {
      ctx.logger?.warn?.(`dsh-unreal-engine-skills: ${skillFile} has no YAML frontmatter — skipped`)
      continue
    }
    const skillName = parsed.data.name
    const description = parsed.data.description
    if (typeof skillName !== 'string' || skillName.length === 0 || typeof description !== 'string' || description.length === 0) {
      ctx.logger?.warn?.(`dsh-unreal-engine-skills: ${skillFile} frontmatter requires name and description — skipped`)
      continue
    }
    ctx.effect(() => skills.register({
      name: skillName,
      description,
      source: 'runtime',
      content: parsed.body,
      resourceBase: { kind: 'directory', path: entry.name === 'all-skills' ? library.root : skillDir },
    }), `unreal-engine-skills: register skill ${skillName}`)
  }
}

// ---------------------------------------------------------------------------
// Unreal project detection (port of upstream hooks/unreal-context.sh)
// ---------------------------------------------------------------------------

/** Reliable top-level markers only; a bare `Engine` directory is NOT a marker. */
function isProjectRoot(dir) {
  if (existsSync(join(dir, 'GenerateProjectFiles.bat'))
    || existsSync(join(dir, 'GenerateProjectFiles.sh'))
    || existsSync(join(dir, 'GenerateProjectFiles.command'))) {
    return true
  }
  try {
    return readdirSync(dir).some((file) => file.toLowerCase().endsWith('.uproject'))
  } catch {
    return false
  }
}

function findProjectRoot(start) {
  let dir = start
  for (let depth = 0; depth < 16 && dir.length > 0; depth += 1) {
    if (isProjectRoot(dir)) return dir
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
  return undefined
}

function buildUnrealNote(root, library, config) {
  const projects = readdirSync(root).filter(file => file.toLowerCase().endsWith('.uproject'))
  const engine = existsSync(join(root, 'Engine', 'Build', 'Build.version')) ? root : undefined
  let note = 'This working directory is an Unreal Engine project.'
  if (projects.length > 1) {
    note += ' Multiple .uproject files are present. Identify the intended project before selecting workflows.'
  } else {
    const project = projects.length ? join(root, projects[0]) : undefined
    if (project) note += ` Workspace project: ${project}.`
    else note += ' This is an engine workspace. Identify the intended project before using an editor.'
    try {
      const { series } = resolveTarget({ project, engine })
      note += ` Workspace engine series: UE ${series}.`
    } catch (error) {
      note += ` Workflow target unresolved: ${error.message}`
    }
  }
  note += ' Prefer Unreal Engine conventions (C++/UObject patterns, Slate, UHT reflection) when suggesting code.'
  note += ' Use unreal-engine-workflows for versioned guidance. Confirm the responding editor project and engine before live skill lookup. Repeat identification and discovery after switching editors or reconnecting.'
  note += ' Use the `unreal-mcp` skill for tasks that involve driving the Unreal Editor via MCP.'
  if (library.root) note += ' Use all-skills for version-specific UE development references.'
  if (library.insights) note += ' For recorded traces use unreal-insights, separately from the editor connection.'
  if (isManual(config)) {
    note += ' Manual Unreal MCP is active. Verify the configured editor identity against this workspace before using its tools.'
  } else if (library.router) {
    note += ' Use mcp__unreal-mcp__ue_status first, then ue_list_tools and ue_call_tool. This session targets its own workspace. Never retry with another editor, fixed address or Canvas. If multiple projects are present, pass the intended absolute project path.'
  } else {
    note += ' Automatic Unreal MCP requires a linked library with scripts/ue_mcp_router.py. Keep editor actions offline until it is available or Manual is explicitly selected.'
  }
  return note
}

function unrealNoteFor(cwd, library, config) {
  if (typeof cwd !== 'string' || cwd.length === 0) return ''
  try {
    const root = findProjectRoot(cwd)
    return root === undefined ? '' : buildUnrealNote(root, library, config)
  } catch {
    return ''
  }
}

function registerUnrealContext(ctx, library, config) {
  const systemPrompt = ctx.get('systemPrompt')
  if (systemPrompt === undefined || typeof systemPrompt.context !== 'function') {
    ctx.logger?.warn?.('dsh-unreal-engine-skills: systemPrompt service unavailable — Unreal context not injected')
    return
  }
  ctx.effect(() => systemPrompt.context({
    name: UNREAL_CONTEXT_NAME,
    order: UNREAL_CONTEXT_ORDER,
    text: ({ agent }) => unrealNoteFor(agent?.session?.header?.cwd, library, config),
  }), 'unreal-engine-skills: unreal project context')
}

// ---------------------------------------------------------------------------
// Agent-scoped editor connections
// ---------------------------------------------------------------------------

const MCP_ROW_NAME = '@deepseek-ai/dsh-mcp-client'
const MCP_ROW_ID = 'unreal-mcp'
const TOOL_PREFIX = 'mcp__unreal-mcp__'
const ROUTER_TOOLS = new Set(['ue_status', 'ue_list_tools', 'ue_call_tool'])

function unwrap(value) {
  return typeof value?.get === 'function' ? value.get() : value
}

function isManual(config) {
  return unwrap(config.mode) === 'manual'
}

function manualSettings(tree, config) {
  const rows = tree.store['unreal-manual-template']?.options.config
  const row = rows?.find(item => item.id === MCP_ROW_ID && item.name === MCP_ROW_NAME)
  if (!row || row.disabled === true) return
  const settings = { ...row.config }
  if (settings.transport !== 'streamable-http') return settings
  settings.url = process.env.UNREAL_MCP_URL ?? localMcpUrl(unwrap(config.port), unwrap(config.path))
  return settings
}

function projectSettings(cwd, library) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return
  const root = findProjectRoot(cwd)
  if (!root) return
  if (!library.router) throw new Error('Link an up-to-date Unreal Engine Skills Library with scripts/ue_mcp_router.py, or explicitly select Manual.')
  const files = readdirSync(root, { withFileTypes: true }).filter(item => item.isFile() && item.name.toLowerCase().endsWith('.uproject'))
  const projects = files.map(file => join(root, file.name))
  const target = projects.length === 1 ? ['--project', projects[0]] : ['--require-project']
  return {
    projects,
    settings: {
      serverName: MCP_ROW_ID,
      transport: 'stdio',
      command: process.platform === 'win32' ? 'python' : 'python3',
      args: ['-B', library.router, ...target],
      cwd,
      env: { PYTHONUTF8: '1' },
      failOnStartupError: false,
      toolCallTimeoutMs: 300000,
      reconnect: { enabled: false },
    },
  }
}

function matchesProject(project, explicit) {
  if (typeof explicit !== 'string' || !isAbsolute(explicit)) return false
  try {
    const target = realpathSync(explicit)
    return realpathSync(project) === target || realpathSync(dirname(project)) === target
  } catch {
    return false
  }
}

function registerConnections(ctx, tree, config, library) {
  const active = new Map()
  let stopped = false
  let refresh = Promise.resolve()
  const warn = error => ctx.logger?.warn?.(`dsh-unreal-engine-skills: MCP: ${String(error)}`)
  const unmount = async agent => {
    const binding = active.get(agent)
    active.delete(agent)
    await binding?.fiber?.dispose()
  }
  const mount = async agent => {
    if (stopped || active.has(agent)) return
    const manual = isManual(config)
    const cwd = agent?.session?.header?.cwd
    let binding
    try {
      const route = manual ? { settings: manualSettings(tree, config) } : projectSettings(cwd, library)
      if (!route?.settings) return
      if (!agent.ctx?.plugin || (!manual && !ctx.tools.guard)) throw new Error('This Harness version does not support scoped MCP. Update Harness.')
      binding = { manual, cwd, projects: route.projects }
      active.set(agent, binding)
      const module = await tree.import(MCP_ROW_NAME)
      if (active.get(agent) !== binding || stopped) return
      if (!module.McpClientHost || !agent.ctx.isolate) {
        if (!manual) throw new Error('Automatic mode requires a Harness build with scoped MCP clients.')
        binding.fiber = agent.ctx.plugin(module, route.settings)
        await binding.fiber.await()
        return
      }
      const scope = agent.ctx.isolate('mcpClientHost')
      binding.fiber = scope.plugin(module.McpClientHost)
      await binding.fiber.await()
      if (active.get(agent) !== binding || stopped) return
      const host = scope.get('mcpClientHost')
      const settings = host.validate(route.settings, [MCP_ROW_ID])
      binding.status = await host.mount(settings).ready
    } catch (error) {
      if (binding && active.get(agent) === binding) await unmount(agent)
      warn(error)
    }
  }

  ctx.tools.guard?.(exec => {
    if (!exec.name.startsWith(TOOL_PREFIX)) return
    const binding = active.get(exec.agent)
    if (!binding?.fiber || binding.manual !== isManual(config) || binding.cwd !== exec.agent?.session?.header?.cwd) {
      return 'No Unreal MCP connection for this session. Reopen the intended project workspace.'
    }
    if ((!binding.manual || binding.status) && !binding.status?.registers(exec.definition)) {
      return 'This tool does not belong to the current Unreal MCP session. Refresh the tool list.'
    }
    const explicit = exec.arguments?.project
    if (binding.projects?.length && explicit !== undefined && ROUTER_TOOLS.has(exec.name.slice(TOOL_PREFIX.length))
      && !binding.projects.some(project => matchesProject(project, explicit))) {
      return 'This session is bound to a different Unreal project. Open that worktree in a separate session.'
    }
  })
  ctx.on('agent/created', ({ agent }) => mount(agent))
  ctx.on('agent/disposed', ({ agent }) => unmount(agent))
  ctx.effect(() => async () => {
    stopped = true
    await Promise.all([...active.keys()].map(unmount))
  })
  const connect = () => Promise.all((ctx.get('agents')?.list() ?? []).map(mount))
  void connect()
  return async paths => {
    if (!paths.some(([field]) => field === 'mode' || (isManual(config) && (field === 'port' || field === 'path')))) return
    refresh = refresh.catch(warn).then(async () => {
      await Promise.all([...active.keys()].map(unmount))
      if (!stopped) await connect()
    })
    await refresh
  }
}

function localMcpUrl(port, path) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof path !== 'string' || !MCP_PATH_PATTERN.test(path)) {
    throw new TypeError('Expected an integer port (1-65535) and an absolute URL path without a query or fragment')
  }
  const value = `http://127.0.0.1:${port}${path}`
  const url = new URL(value)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || Number(url.port || 80) !== port || url.username || url.password || url.search || url.hash) {
    throw new TypeError('The form endpoint must stay on HTTP loopback')
  }
  return value
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export function apply(ctx, config) {
  const library = resolveLibrary()
  try {
    registerSkills(ctx, library)
  } catch (error) {
    ctx.logger?.warn?.(`dsh-unreal-engine-skills: skill registration failed: ${String(error)}`)
  }
  try {
    registerUnrealContext(ctx, library, config)
  } catch (error) {
    ctx.logger?.warn?.(`dsh-unreal-engine-skills: Unreal context registration failed: ${String(error)}`)
  }
  try {
    // This bundle ships its own Plugins-page form, so no auto-generated page.
    ctx.inject(['settings'], (child) => {
      child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
    })
  } catch {
    // Settings service absent: the plugin still works, the page just isn't served.
  }
  const tree = ctx.fiber?.entry?.parent.tree
  if (!tree) return
  let refresh
  ctx.inject(['tools'], child => {
    refresh = registerConnections(child, tree, config, library)
    child.effect(() => () => { refresh = undefined })
  })
  ctx.on('loader/volatile-update', paths => {
    refresh?.(paths).catch(error => ctx.logger?.warn?.(`dsh-unreal-engine-skills: MCP settings: ${String(error)}`))
  })
}
