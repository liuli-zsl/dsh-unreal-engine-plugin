import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as plugin from '../lib/index.js'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const [resources, ...manifests] = process.argv.slice(2)
assert.ok(resources && [0, 2].includes(manifests.length), 'Pass Desktop resources, optionally followed by two authorized launch JSON files.')
const load = name => import(pathToFileURL(join(resolve(resources), 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', name, 'lib/index.js')).href)
const { Context } = await load('cordis')
const { Loader, Group } = await load('cordis-plugin-loader')
const { createScope, scopeTarget } = await load('dsh-scope')
const { ToolsService } = await load('dsh-tools')
const boot = await load('dsh-app-boot')
const client = await load('dsh-mcp-client')
const servers = []
const base = mkdtempSync(join(tmpdir(), 'dsh-ue-router-'))

async function fixture(id) {
  const directory = join(base, 'Work tree ' + id)
  const project = join(directory, 'Twin.uproject')
  mkdirSync(join(directory, 'Saved/Logs'), { recursive: true })
  writeFileSync(project, '{"EngineAssociation":"5.9"}')
  const instanceId = 'fixture-' + id
  const processId = process.pid + id
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') return res.writeHead(405).end()
    let body = ''
    for await (const chunk of req) body += chunk
    const { id: requestId, method, params } = JSON.parse(body)
    if (requestId == null) return res.writeHead(202).end()
    if (method === 'server/discover') {
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        jsonrpc: '2.0', id: requestId, error: { code: -32601, message: 'Method not found' },
      }))
    }
    const result = method === 'initialize'
      ? { protocolVersion: params.protocolVersion, serverInfo: { name: 'isolated-ue', version: '1' }, capabilities: { tools: {} },
        _meta: { 'com.epicgames.unrealengine/instance': { projectFile: project, instanceId, processId } } }
      : method === 'tools/list'
        ? { tools: [{ name: 'call_tool', description: 'Read level', inputSchema: { type: 'object' } }] }
        : { content: [{ type: 'text', text: instanceId + ' level' }] }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: requestId, result }))
  })
  server.listen(0, '127.0.0.1')
  servers.push(server)
  await once(server, 'listening')
  const { port } = server.address()
  writeFileSync(join(directory, 'Saved/Logs/Twin.log'), 'LogModelContextProtocol: Starting MCP server on port ' + port)
  return { project, instanceId, processId, url: 'http://127.0.0.1:' + port + '/mcp' }
}

const ctx = new Context()
const agents = []
const scopes = []
try {
  const targets = manifests.length
    ? manifests.map(path => JSON.parse(readFileSync(path, 'utf8')))
    : await Promise.all([fixture(1), fixture(2)])
  await ctx.plugin(Loader)
  ctx.loader.builtins.group = Group
  ctx.provide('skills', { register: () => () => {} })
  ctx.provide('systemPrompt', { tools() {}, section() {}, context: () => () => {}, getSectionOrder: () => 1 })
  ctx.provide('agents', { list: () => agents })
  await ctx.plugin(ToolsService)
  ctx.loader.import = async name => {
    if (name === 'dsh-unreal-engine-skills') return plugin
    if (name === 'cordis:group') return Group
    assert.equal(name, '@deepseek-ai/dsh-mcp-client')
    return client
  }
  const patch = boot.loadOptionalPatches('dsh', join(root, 'cordis.patch.yml'))
  const legacy = [
    { id: 'unreal-engine-skills', config: { port: 9999, path: '/mcp' } },
    { id: 'unreal-mcp', name: '@deepseek-ai/dsh-mcp-client', disabled: false,
      config: { transport: 'streamable-http', serverName: 'unreal-mcp', url: 'http://127.0.0.1:9999/mcp' } },
  ]
  const rows = boot.composeEntries([patch, legacy]).filter(row => row.id !== 'unreal-insights')
  await ctx.loader.root.update(rows)
  await ctx.loader.await()
  assert.equal(ctx.loader.store['unreal-mcp'].disabled, true)
  assert.equal(ctx.loader.store['unreal-mcp'].fiber, undefined)
  const prefix = 'mcp__unreal-mcp__'
  const invoke = async (agent, name, args = {}) => {
    const definition = ctx.tools.getRegistration(prefix + name, agent)
    assert.ok(definition, name + ' was not registered in this agent')
    const exec = { name: prefix + name, definition, agent, arguments: args, signal: AbortSignal.timeout(20000) }
    assert.equal(ctx.tools.checkGuards(exec), undefined)
    const result = await definition.execute(args, exec)
    assert.ok(!result.isError, JSON.stringify(result))
    return result.content[0].text
  }
  await Promise.all(targets.map(async ({ project }, id) => {
    const agent = { id: String(id), session: { header: { cwd: dirname(project) } } }
    const scope = createScope(ctx, agent)
    scopes[id] = scope
    agent.ctx = scope.ctx
    agents[id] = agent
    await ctx.serial(scopeTarget(agent, agent), 'agent/created', { agent })
  }))
  assert.equal(ctx.tools.getRegistration(prefix + 'ue_status'), undefined)
  for (const [id, agent] of agents.entries()) {
    const expected = targets[id]
    const status = JSON.parse(await invoke(agent, 'ue_status'))
    assert.equal(status.verified, true)
    assert.equal(realpathSync(status.projectFile), realpathSync(expected.project))
    for (const key of ['processId', 'instanceId', 'url']) assert.equal(status[key], expected[key])
    const name = prefix + 'ue_status'
    const denied = ctx.tools.checkGuards({ name, definition: ctx.tools.getRegistration(name, agent), agent, arguments: { project: targets[1 - id].project } })
    const foreign = ctx.tools.checkGuards({ name, definition: ctx.tools.getRegistration(name, agents[1 - id]), agent, arguments: {} })
    assert.match(foreign.reason, /does not belong/)
    assert.match(denied.reason, /different Unreal project/)
    const text = await invoke(agent, 'call_tool', { toolset_name: 'EditorToolset.LevelToolset', tool_name: 'GetCurrentLevel', arguments: {} })
    if (!manifests.length) assert.ok(text.includes(expected.instanceId))
    console.log('Agent', id, status.url, status.processId, text.slice(0, 160))
  }
  console.log('Harness', boot.getDshRuntimeVersion(), 'confirmed two isolated editor connections')
  if (!manifests.length) {
    delete process.env.UNREAL_MCP_URL
    const switchMode = async mode => {
      const changed = structuredClone(rows)
      changed.find(row => row.id === 'unreal-engine-skills').config = {
        mode, port: Number(new URL(targets[0].url).port), path: '/mcp',
      }
      await ctx.loader.root.update(changed)
      await ctx.loader.await()
      for (let count = 0; count < 100; count++) {
        const ready = agents.every(agent => {
          const attached = name => ctx.tools.getRegistration(prefix + name, agent)
          return Boolean(attached('ue_status')) === (mode === 'auto') && attached('call_tool')
        })
        if (ready) return
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      throw new Error('Host did not switch to ' + mode)
    }
    await switchMode('manual')
    assert.ok((await invoke(agents[1], 'call_tool')).includes(targets[0].instanceId))
    await switchMode('auto')
    assert.equal(JSON.parse(await invoke(agents[1], 'ue_status')).instanceId, targets[1].instanceId)
    console.log('Manual selection and return to automatic routing passed')
  }
} finally {
  for (const scope of scopes) await scope?.dispose()
  await ctx.fiber.dispose()
  for (const server of servers) server.close()
  rmSync(base, { recursive: true, force: true })
}
