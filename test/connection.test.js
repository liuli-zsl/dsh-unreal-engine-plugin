import assert from 'node:assert/strict'
import fs, { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { apply, Config } from '../lib/index.js'
import resolveLibrary from '../lib/library.cjs'

const referenceRoot = new URL('../skills/all-skills/', import.meta.url)
const configFile = new URL('library.json', referenceRoot)
const linked = Boolean(resolveLibrary().root)
const baseSkills = ['create-toolset', 'unreal-engine-workflows', 'unreal-mcp', 'unreal-skill']

const defaults = {
  serverName: 'unreal-mcp',
  transport: 'streamable-http',
  url: 'http://127.0.0.1:8000/mcp',
  failOnStartupError: false,
  toolCallTimeoutMs: 300000,
  reconnect: { enabled: true, initialDelayMs: 1000, maxDelayMs: 30000, maxAttempts: 120 },
}

const validPaths = ['/', '/mcp', '/custom/mcp/', '/mcp-v2_1', '/%E4%B8%AD', '/mcp%20endpoint', '//still-a-path']
const invalidPaths = ['', 'mcp', '@example.com/mcp', 'http://example.com/mcp', '/mcp?key=value', '/mcp#fragment', '/mcp\\other', '/mcp endpoint', '/mcp\n', '/mcp\r', '/mcp\0', '/%ZZ', '/%']

const settle = () => new Promise(resolve => setImmediate(resolve))

async function runPlugin({ raw = {}, config: prepared, current = structuredClone(defaults), env, workspaces = [undefined], fail = false } = {}) {
  const warnings = [], skills = [], contexts = [], connections = []
  const handlers = new Map()
  let guard
  const tree = {
    store: {
      'unreal-manual-template': { options: { config: [{ id: 'unreal-mcp', name: '@deepseek-ai/dsh-mcp-client', config: current }] } },
    },
    import: async name => {
      assert.equal(name, '@deepseek-ai/dsh-mcp-client')
      return { McpClientHost: class {} }
    },
  }
  const agents = workspaces.map(cwd => ({
    session: { header: { cwd } },
    ctx: {
      plugin() { throw new Error('expected a scoped client') },
      isolate(name) {
        assert.equal(name, 'mcpClientHost')
        const handle = { disposed: false }
        return {
          plugin: () => ({ await: async () => {}, dispose: async () => { handle.disposed = true } }),
          get: () => ({
            validate: value => value,
            mount(settings) {
              connections.push(Object.assign(handle, { settings }))
              if (fail) throw new Error('fixture mount failure')
              return { ready: Promise.resolve({ registers: definition => definition === handle }) }
            },
          }),
        }
      },
    },
  }))
  const services = {
    skills: { register: (skill) => { skills.push(skill); return () => {} } },
    systemPrompt: { context: (context) => { contexts.push(context); return () => {} } },
    agents: { list: () => agents },
  }
  const ctx = {
    fiber: { entry: { parent: { tree } } },
    tools: { guard: fn => { guard = fn } },
    get: (name) => services[name], effect: fn => fn(),
    inject: ([name], fn) => { if (name === 'tools') fn(ctx) },
    on: (event, handler) => { handlers.set(event, handler); return () => {} },
    logger: { warn: (message) => warnings.push(message) },
  }
  const result = await Config['~standard'].validate(raw)
  assert.equal(result.issues, undefined, 'fixture config must validate')
  const previous = process.env.UNREAL_MCP_URL
  try {
    if (env === undefined) delete process.env.UNREAL_MCP_URL
    else process.env.UNREAL_MCP_URL = env
    apply(ctx, prepared ?? result.value)
    await settle()
  } finally {
    if (previous === undefined) delete process.env.UNREAL_MCP_URL
    else process.env.UNREAL_MCP_URL = previous
  }
  return { connections, agents, warnings, skills, contexts, handlers, guard }
}

function createWorktrees(t) {
  const parent = mkdtempSync(join(tmpdir(), 'dsh-mcp-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  return ['A', 'B'].map(name => {
    const root = join(parent, '工程 ' + name)
    mkdirSync(join(root, 'Source'), { recursive: true })
    writeFileSync(join(root, 'Twin.uproject'), '{}')
    return root
  })
}

function mockLibrary(t) {
  const { config, library } = libraryFixture(t)
  const router = join(library, 'scripts', 'ue_mcp_router.py')
  writeFileSync(router, '')
  writeFileSync(config, JSON.stringify({ root: library }))
  for (const method of ['lstatSync', 'readFileSync']) {
    const original = fs[method]
    t.mock.method(fs, method, (file, ...rest) => original(file === fileURLToPath(configFile) ? config : file, ...rest))
  }
  return router
}

test('Config defaults remain volatile and accept integer port boundaries', async () => {
  const result = await Config['~standard'].validate({})
  assert.equal(result.value.mode.get(), 'auto')
  for (const mode of ['Manual', 'manual\n', '', 0, true]) assert.ok((await Config['~standard'].validate({ mode })).issues)
  assert.equal(result.value.port.get(), 8000)
  assert.equal(result.value.path.get(), '/mcp')
  for (const port of [1, 80, 8000, 65535]) {
    assert.equal((await Config['~standard'].validate({ port })).issues, undefined)
  }
})

test('Config rejects fractional, non-finite, out-of-range and non-number ports', async () => {
  for (const port of [0, -1, 65536, 8000.5, NaN, Infinity, '8000']) {
    assert.ok((await Config['~standard'].validate({ port })).issues, String(port))
  }
})

test('Config accepts endpoint paths and rejects URLs, queries, fragments and malformed escapes', async () => {
  for (const path of validPaths) assert.equal((await Config['~standard'].validate({ path })).issues, undefined, path)
  for (const path of invalidPaths) assert.ok((await Config['~standard'].validate({ path })).issues, JSON.stringify(path))
})

test('manual mode preserves custom headers, timeout, reconnect options and environment overrides', async () => {
  const current = { ...structuredClone(defaults), headers: { 'X-Review': 'placeholder' }, toolCallTimeoutMs: 600000, reconnect: { enabled: false } }
  const before = structuredClone(current)
  const raw = { mode: 'manual', port: 9999, path: '/custom' }
  const first = await runPlugin({ raw, current })
  assert.deepEqual(first.connections[0].settings, { ...before, url: 'http://127.0.0.1:9999/custom' })
  const env = 'https://example.com/explicit'
  const second = await runPlugin({ raw, current, env })
  assert.deepEqual(second.connections[0].settings, { ...before, url: env })
  assert.deepEqual(current, before)
})

test('manual mode keeps a custom transport intact', async () => {
  const current = { serverName: 'unreal-mcp', transport: 'stdio', command: 'proxy' }
  const { connections } = await runPlugin({ raw: { mode: 'manual', port: 9999 }, current, env: 'https://example.com' })
  assert.deepEqual(connections[0].settings, current)
})

test('auto creates a separate scoped client per worktree and rejects cross-session calls', async t => {
  const router = mockLibrary(t)
  const roots = createWorktrees(t)
  const workspaces = roots.map(root => join(root, 'Source'))
  const { agents, connections, guard, handlers, contexts } = await runPlugin({
    raw: { port: 9999 }, env: 'http://127.0.0.1:9999/mcp', workspaces,
  })
  assert.equal(connections.length, 2)
  for (const [id, { settings }] of connections.entries()) {
    const project = join(roots[id], 'Twin.uproject')
    assert.equal(settings.transport, 'stdio')
    assert.deepEqual(settings.args, ['-B', router, '--project', project])
    assert.equal(settings.cwd, workspaces[id])
    assert.equal(settings.url, undefined)
    const agent = agents[id]
    const exec = { name: 'mcp__unreal-mcp__ue_status', agent, definition: connections[id] }
    assert.equal(guard(exec), undefined)
    assert.equal(guard({ ...exec, arguments: { project } }), undefined)
    assert.match(guard({ ...exec, arguments: { project: roots[1 - id] } }), /different Unreal project/)
    assert.match(guard({ ...exec, definition: connections[1 - id] }), /does not belong/)
    assert.match(contexts[0].text({ agent }), /ue_status/)
  }
  await handlers.get('agent/created')({ agent: agents[0] })
  assert.equal(connections.length, 2)
  await handlers.get('agent/disposed')({ agent: agents[1] })
  assert.equal(connections[1].disposed, true)
  assert.equal(connections[0].disposed, false)
  assert.equal(guard({ name: 'mcp__unreal-insights__trace_open' }), undefined)
  assert.match(guard({ name: 'mcp__unreal-mcp__ue_status', agent: agents[1] }), /No Unreal MCP/)
})

test('ambiguous projects require a path and unrelated workspaces do not mount a client', async t => {
  const router = mockLibrary(t)
  const [root, other] = createWorktrees(t)
  writeFileSync(join(root, 'Second.uproject'), '{}')
  const { connections, guard, agents } = await runPlugin({ workspaces: [undefined, 'relative', tmpdir(), root] })
  assert.equal(connections.length, 1)
  assert.deepEqual(connections[0].settings.args, ['-B', router, '--require-project'])
  assert.match(guard({ name: 'mcp__unreal-mcp__ue_status' }), /No Unreal MCP/)
  const exec = { name: 'mcp__unreal-mcp__ue_status', agent: agents.at(-1), definition: connections[0] }
  assert.equal(guard({ ...exec, arguments: { project: join(root, 'Second.uproject') } }), undefined)
  assert.match(guard({ ...exec, arguments: { project: join(other, 'Twin.uproject') } }), /different Unreal project/)
})

test('auto failures close the client and never try a global endpoint', async t => {
  mockLibrary(t)
  const [root] = createWorktrees(t)
  const { connections, warnings, guard, agents } = await runPlugin({ workspaces: [root], fail: true })
  assert.match(warnings[0], /fixture mount failure/)
  assert.equal(connections.length, 1)
  assert.equal(connections[0].settings.transport, 'stdio')
  assert.equal(connections[0].disposed, true)
  assert.match(guard({ name: 'mcp__unreal-mcp__ue_status', agent: agents[0] }), /No Unreal MCP/)
})

test('all form-built endpoints stay on HTTP loopback with no URL credentials', async () => {
  for (const path of validPaths) {
    const result = await runPlugin({ raw: { mode: 'manual', port: 9999, path } })
    const url = new URL(result.connections[0].settings.url)
    assert.equal(url.origin, 'http://127.0.0.1:9999')
    assert.equal(url.username, '')
    assert.equal(url.password, '')
    assert.equal(url.search, '')
    assert.equal(url.hash, '')
  }
})

test('missing configEditor or HMR does not prevent skill registration', async () => {
  for (const options of [{}, { raw: { mode: 'manual', port: 9999 } }]) {
    const result = await runPlugin(options)
    assert.deepEqual(result.skills.map((skill) => skill.name).sort(), linked ? ['all-skills', ...baseSkills] : baseSkills)
    assert.equal(result.warnings.length, 0)
  }
})

test('the package ships a single library entry and keeps linked data out of the distribution', () => {
  const { files } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.ok(!files.includes('skills') && !files.includes('skills/all-skills'))
  assert.deepEqual(files.filter(x => x.startsWith('skills/all-skills/')), ['skills/all-skills/SKILL.md'])
  const body = readFileSync(new URL('SKILL.md', referenceRoot), 'utf8')
  assert.match(body, /^---\r?\nname: all-skills\r?\ndescription: "[^\n]+"\r?\n---/)
  for (const index of ['ue5.8.md', 'ue5.9.md', 'shared.md', 'sources.json']) {
    assert.ok(body.includes('references/' + index))
  }
})

test('the optional library resolves through the registered runtime directory', { skip: !linked }, async () => {
  const { skills } = await runPlugin()
  const library = skills.find(x => x.name === 'all-skills')
  const root = library.resourceBase.path
  const expectedLibrary = existsSync(configFile)
    ? join(JSON.parse(readFileSync(configFile, 'utf8')).root)
    : join(fileURLToPath(referenceRoot), '.')
  assert.equal(root, expectedLibrary)
  const sources = JSON.parse(readFileSync(join(root, 'references', 'sources.json')))
  for (const [group, count] of [['ue5.8', 106], ['ue5.9', 125], ['shared', 4]]) {
    assert.ok(existsSync(join(root, 'references', group + '.md')))
    assert.equal(sources[group].flatMap(s => s.topics).length, count)
  }
  for (const script of ['review_release', 'audit_registry', 'audit_engine', 'insights_mcp', 'ue_mcp']) {
    assert.ok(existsSync(join(root, 'scripts', script + '.py')), script)
  }
  const mcp = skills.find(x => x.name === 'unreal-mcp')
  assert.ok(mcp.content.includes('../all-skills/library.json'))
  for (const name of ['discovery', 'insights']) {
    const path = 'references/unreal-mcp/' + name + '.md'
    assert.ok(mcp.content.includes(path) && existsSync(join(root, path)))
  }
})

function libraryFixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'dsh-library-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const entry = join(base, 'entry')
  const library = join(base, 'UE 资料库')
  const config = join(entry, 'library.json')
  for (const root of [entry, library]) {
    mkdirSync(join(root, 'references'), { recursive: true })
    writeFileSync(join(root, 'references', 'sources.json'), '{}')
    mkdirSync(join(root, 'scripts'))
    writeFileSync(join(root, 'scripts', 'insights_mcp.py'), '')
  }
  return { entry, library, config }
}

test('the explicit library root wins over legacy resources and resolves the script there', t => {
  const { entry, library, config } = libraryFixture(t)
  assert.equal(resolveLibrary(entry).root, entry)
  writeFileSync(config, JSON.stringify({ root: library.replaceAll('\\', '/') }))
  const insights = join(library, 'scripts', 'insights_mcp.py')
  assert.deepEqual(resolveLibrary(entry), { root: library, insights, router: undefined })
  const router = join(library, 'scripts', 'ue_mcp_router.py')
  writeFileSync(router, '')
  rmSync(insights)
  assert.deepEqual(resolveLibrary(entry), { root: library, insights: undefined, router })
})

test('invalid library settings never select stale scripts', t => {
  const { entry, library, config } = libraryFixture(t)
  for (const raw of ['not-json', '{}', '{"root":"relative"}', '{"root":123}', JSON.stringify({ root: join(library, 'gone') })]) {
    writeFileSync(config, raw)
    assert.deepEqual(resolveLibrary(entry), {})
  }
  assert.deepEqual(resolveLibrary(join(entry, 'empty')), {})
})

test('a checkout without library resources still registers the four core skills', async t => {
  for (const method of ['statSync', 'lstatSync']) {
    const stat = fs[method]
    t.mock.method(fs, method, (file, options) => {
      if (String(file).startsWith(fileURLToPath(referenceRoot))) return undefined
      return stat(file, options)
    })
  }
  const [root] = createWorktrees(t)
  const result = await runPlugin({ workspaces: [root], raw: { port: 9999 } })
  assert.deepEqual(result.skills.map(skill => skill.name).sort(), baseSkills)
  assert.deepEqual(result.connections, [])
  assert.match(result.warnings[0], /ue_mcp_router.py/)
  assert.match(result.contexts[0].text({ agent: result.agents[0] }), /requires a linked library/)
})

test('project context uses the real skill files and detects parent project roots', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-unreal-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const project = join(root, 'project')
  mkdirSync(join(project, 'Source'), { recursive: true })
  writeFileSync(join(project, 'Example.uproject'), '{}')
  const result = await runPlugin()
  for (const skill of result.skills) {
    assert.ok(skill.content.length > 100)
    assert.equal(skill.resourceBase.kind, 'directory')
  }
  const note = (cwd) => result.contexts[0].text({ agent: { session: { header: { cwd } } } })
  assert.match(note(join(project, 'Source')), /Example\.uproject/)
  const descriptor = join(project, 'Example.uproject')
  for (const series of ['5.8', '5.9']) {
    writeFileSync(descriptor, JSON.stringify({ EngineAssociation: series }))
    assert.ok(note(join(project, 'Source')).includes(`Workspace engine series: UE ${series}.`))
  }
  writeFileSync(join(project, 'Second.uproject'), '{"EngineAssociation":"5.8"}')
  assert.match(note(project), /Multiple .uproject/)
  assert.doesNotMatch(note(project), /Workspace engine series/)
  assert.equal(note(root), '')
  assert.equal(note(undefined), '')
})

test('saving a mode or manual port rebinds active agents without changing the profile template', async t => {
  mockLibrary(t)
  const [root] = createWorktrees(t)
  const live = { mode: 'auto', port: 9999, path: '/mcp' }
  const config = Object.fromEntries(Object.keys(live).map(key => [key, { get: () => live[key] }]))
  const { connections, handlers } = await runPlugin({ config, workspaces: [root] })
  const refresh = async key => {
    handlers.get('loader/volatile-update')([[key]])
    await settle()
  }
  await refresh('port')
  assert.equal(connections.length, 1)
  live.mode = 'manual'
  await refresh('mode')
  assert.equal(connections[0].disposed, true)
  assert.equal(connections[1].settings.url, 'http://127.0.0.1:9999/mcp')
  live.port = 7788
  await refresh('port')
  assert.equal(connections[1].disposed, true)
  assert.equal(connections[2].settings.url, 'http://127.0.0.1:7788/mcp')
  live.mode = 'auto'
  await refresh('mode')
  assert.equal(connections[2].disposed, true)
  assert.equal(connections[3].settings.transport, 'stdio')
})
