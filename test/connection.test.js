import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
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

async function runPlugin({ raw = {}, config: preparedConfig, current = structuredClone(defaults), env, noEditor = false, noHmr = false, rejectEdit = false, currentAtEdit } = {}) {
  const writes = [], warnings = [], skills = [], contexts = []
  const handlers = new Map()
  const transaction = new AsyncLocalStorage()
  const entry = { options: { id: 'unreal-mcp', name: '@deepseek-ai/dsh-mcp-client' }, fiber: { config: current } }
  const services = {
    skills: { register: (skill) => { skills.push(skill); return () => {} } },
    systemPrompt: { context: (context) => { contexts.push(context); return () => {} } },
    ...(!noEditor && { configEditor: {
      configuration: () => [{ entry }],
      edit: async (_entry, change) => {
        assert.equal(transaction.getStore(), undefined, 'config writes must leave the apply transaction')
        if (rejectEdit) throw new Error('fixture edit failure')
        writes.push(change(currentAtEdit ?? current, structuredClone(defaults)))
      },
    } }),
    ...(!noHmr && { hmr: { executing: transaction } }),
  }
  const ctx = {
    get: (name) => services[name], effect: (fn) => fn(), inject: () => {},
    on: (event, handler) => { handlers.set(event, handler); return () => {} },
    logger: { warn: (message) => warnings.push(message) },
  }
  const result = await Config['~standard'].validate(raw)
  assert.equal(result.issues, undefined, 'fixture config must validate')
  const activeConfig = preparedConfig ?? result.value
  const previous = process.env.UNREAL_MCP_URL
  try {
    if (env === undefined) delete process.env.UNREAL_MCP_URL
    else process.env.UNREAL_MCP_URL = env
    if (noHmr) apply(ctx, activeConfig)
    else transaction.run('apply', () => apply(ctx, activeConfig))
    await new Promise((resolve) => setImmediate(resolve))
  } finally {
    if (previous === undefined) delete process.env.UNREAL_MCP_URL
    else process.env.UNREAL_MCP_URL = previous
  }
  return { writes, warnings, skills, contexts, handlers }
}

test('Config defaults remain volatile and accept integer port boundaries', async () => {
  const result = await Config['~standard'].validate({})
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

test('changing the endpoint preserves current headers, timeout and reconnect overrides', async () => {
  const current = { ...structuredClone(defaults), headers: { 'X-Review': 'placeholder' }, toolCallTimeoutMs: 600000, reconnect: { enabled: false } }
  const before = structuredClone(current)
  const result = await runPlugin({ raw: { port: 9999, path: '/custom' }, current })
  assert.deepEqual(result.writes, [{ ...before, url: 'http://127.0.0.1:9999/custom' }])
  assert.deepEqual(current, before, 'the config edit must not mutate the source object')
})

test('the edit uses the latest config rather than the pre-write snapshot', async () => {
  const currentAtEdit = { ...structuredClone(defaults), toolCallTimeoutMs: 900000 }
  const result = await runPlugin({ raw: { port: 9999 }, currentAtEdit })
  assert.equal(result.writes[0].toolCallTimeoutMs, 900000)
})

test('partial current config retains inherited connection defaults', async () => {
  const result = await runPlugin({ raw: { port: 9999 }, current: { transport: 'streamable-http', url: defaults.url } })
  assert.deepEqual(result.writes, [{ ...defaults, url: 'http://127.0.0.1:9999/mcp' }])
})

test('unchanged URL does not write; custom transports are left alone', async () => {
  assert.deepEqual((await runPlugin()).writes, [])
  for (const transport of ['stdio', 'sse']) {
    assert.deepEqual((await runPlugin({ raw: { port: 9999 }, current: { transport, command: 'proxy' } })).writes, [])
  }
})

test('UNREAL_MCP_URL overrides the form while preserving other settings', async () => {
  const result = await runPlugin({ raw: { port: 9999 }, env: 'https://example.com/custom', current: { ...defaults, toolCallTimeoutMs: 600000 } })
  assert.equal(result.writes[0].url, 'https://example.com/custom')
  assert.equal(result.writes[0].toolCallTimeoutMs, 600000)
})

test('all form-built endpoints stay on HTTP loopback with no URL credentials', async () => {
  for (const path of validPaths) {
    const result = await runPlugin({ raw: { port: 9999, path } })
    const url = new URL(result.writes[0].url)
    assert.equal(url.origin, 'http://127.0.0.1:9999')
    assert.equal(url.username, '')
    assert.equal(url.password, '')
    assert.equal(url.search, '')
    assert.equal(url.hash, '')
  }
})

test('missing configEditor or HMR does not prevent skill registration', async () => {
  for (const options of [{ noEditor: true }, { noHmr: true, raw: { port: 9999 } }]) {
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
  assert.deepEqual(resolveLibrary(entry), { root: library, insights })
  rmSync(insights)
  assert.deepEqual(resolveLibrary(entry), { root: library, insights: undefined })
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
  const result = await runPlugin()
  assert.deepEqual(result.skills.map(skill => skill.name).sort(), baseSkills)
  assert.deepEqual(result.writes, [])
})

test('a rejected config edit reports a warning without an unhandled rejection', async () => {
  const result = await runPlugin({ raw: { port: 9999 }, rejectEdit: true })
  assert.equal(result.writes.length, 0)
  assert.match(result.warnings[0], /could not sync unreal-mcp url.*fixture edit failure/)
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

test('a committed volatile endpoint change syncs the MCP row without a re-apply', async () => {
  // The Loader treats volatile-only config changes as a no-remount update and
  // announces them on the fiber's context; the host half must sync on that.
  const live = { port: 8000, path: '/mcp' }
  const config = { port: { get: () => live.port }, path: { get: () => live.path } }
  const result = await runPlugin({ config })
  assert.deepEqual(result.writes, [], 'the default endpoint must not write')
  const volatileUpdate = result.handlers.get('loader/volatile-update')
  assert.equal(typeof volatileUpdate, 'function')
  volatileUpdate([['path']])
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(result.writes, [], 'unrelated volatile fields must not trigger a write')
  live.port = 9999
  volatileUpdate([['port']])
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(result.writes.length, 1)
  assert.equal(result.writes[0].url, 'http://127.0.0.1:9999/mcp')
  assert.equal(result.writes[0].toolCallTimeoutMs, defaults.toolCallTimeoutMs)
  volatileUpdate([['port']])
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(result.writes.length, 1, 'the same desired endpoint must not write twice')
})
