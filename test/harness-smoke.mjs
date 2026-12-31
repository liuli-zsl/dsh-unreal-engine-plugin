// Run with Desktop's Electron in Node mode. Only this checkout's bundle patch is
// read. No app UI, profile edits, model calls, editor connection or trace recording.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const [resources, profile] = process.argv.slice(2).map(arg => resolve(arg))
assert.ok(resources && profile, 'Pass the Desktop resources directory and active profile directory')
const installed = join(profile, 'node_modules', 'dsh-unreal-engine-skills')
assert.equal(realpathSync(installed), realpathSync(root), 'The profile must link this checkout')
function load(name) {
  const dir = join(resources, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', name)
  return import(pathToFileURL(join(dir, 'lib', 'index.js')).href)
}

const { Context } = await load('cordis')
const { SkillRegistry } = await load('dsh-skill')
const { interpolate } = await load('cordis-plugin-loader')
const boot = await load('dsh-app-boot')
const mcp = await load('dsh-mcp-client')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
assert.equal(boot.evaluatePluginCompatibility(manifest), undefined)
const rows = boot.composeEntries([boot.loadOptionalPatches('dsh', join(root, 'cordis.patch.yml'))])
const insights = rows.find(row => row.id === 'unreal-insights')
assert.equal(insights.name, '@deepseek-ai/dsh-mcp-client')
assert.equal(interpolate({ get: () => undefined }, insights.disabled), true)
assert.equal(interpolate({ get: () => ({ dir: join(root, 'test') }) }, insights.disabled), true)

const ctx = new Context()
try {
  ctx.provide('profileContext', { name: 'desktop', dir: profile })
  await ctx.plugin(SkillRegistry)
  await ctx.plugin(await import('../lib/index.js'), { port: 9999, path: '/mcp' })
  const names = (await ctx.skills.list()).map(skill => skill.name).sort()
  assert.deepEqual(names, ['all-skills', 'create-toolset', 'unreal-engine-workflows', 'unreal-mcp', 'unreal-skill'])
  const skill = await ctx.skills.get('all-skills')
  const entry = join(root, 'skills', 'all-skills')
  const config = join(entry, 'library.json')
  const expected = existsSync(config) ? resolve(JSON.parse(readFileSync(config, 'utf8')).root) : entry
  assert.equal(skill.resourceBase.path, expected)
  console.log('Library', expected)
  console.log('Harness', boot.getDshRuntimeVersion(), names)

  const row = interpolate(ctx, insights)
  assert.equal(row.disabled, false, 'Check the shared library path')
  assert.equal(row.config.transport, 'stdio')
  assert.equal(realpathSync(row.config.args[1]), realpathSync(join(skill.resourceBase.path, 'scripts', 'insights_mcp.py')))
  // Capture the actual MCP client definitions without starting an agent.
  const tools = new Map()
  ctx.provide('tools', { register(tool) {
    tools.set(tool.name, tool)
    return () => tools.delete(tool.name)
  } })
  await ctx.plugin(mcp, row.config)
  const exec = { signal: AbortSignal.timeout(15000) }
  const status = tools.get('mcp__unreal-insights__insights_status')
  if (status) throw new Error(JSON.stringify(await status.execute({}, exec)))
  for (const name of ['trace_open', 'list_toolsets', 'describe_toolset', 'call_tool']) {
    assert.ok(tools.has('mcp__unreal-insights__' + name), name)
  }
  const result = await tools.get('mcp__unreal-insights__list_toolsets').execute({}, exec)
  assert.ok(result.content.some(part => part.text?.includes('trace-cpu')))
  console.log('Standalone Insights', [...tools.keys()], 'trace-cpu available')
} finally {
  await ctx.fiber.dispose()
}
