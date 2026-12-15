import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { unzipSync } from 'fflate'
import { setTimeout as wait } from 'node:timers/promises'

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cd-')))
process.env.CRANKDEX_HOME = path.join(tmp, 'state')
process.env.CODEX_HOME = path.join(tmp, 'codex')
const { allowed, hex, save, pair, load, state, networks, privateIP, version } = await import(
  '../bridge/state.mjs'
)
const { Sessions, decision } = await import('../bridge/sessions.mjs')
const { Bridge, supported } = await import('../bridge/core.mjs')
const { listenDevice, query } = await import('../bridge/service.mjs')
const { wizard, projectScope } = await import('../bridge/setup.mjs')
const { cipher } = await import('../bridge/wire.mjs')
const { audible, transcribe } = await import('../bridge/voice.mjs')
const project = path.join(tmp, 'one', 'My app')
const other = path.join(tmp, 'two', 'My app')
const disk = path.join(tmp, 'PLAYDATE')
const home = process.env.CODEX_HOME
const sessions = path.join(home, 'sessions')
for (const p of [project, other, sessions, ...['Data', 'Games'].map((f) => path.join(disk, f))])
  fs.mkdirSync(p, { recursive: true })
const thread = '00000000-0000-4000-8000-000000000001'
const cfg = {
  projects: [project],
  codexHome: home,
  language: 'pt',
  auto: false,
  active: true,
  token: hex(32),
  key: hex(32),
  interface: 'no-such-device',
  voice: false,
  approvals: false,
}
const card = ':::question_for_user{recommend=1}\n### Which?\n1. **First**\n2. Second\n:::'
const file = path.join(sessions, 'rollout-test.jsonl')
function fixture(root) {
  return [
    ['session_meta', { id: thread, cwd: root }],
    [
      'response_item',
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Test' }] },
    ],
    ['event_msg', { type: 'task_started' }],
    [
      'response_item',
      {
        type: 'message',
        role: 'assistant',
        phase: 'final_answer',
        content: [{ type: 'output_text', text: card }],
      },
    ],
    ['event_msg', { type: 'task_complete' }],
  ]
    .map(([type, payload]) => JSON.stringify({ type, payload }) + '\n')
    .join('')
}
const root = path.join(tmp, 'Extracted plugin')
const entry = path.join(root, 'Crankdex', 'plugins', 'crankdex', 'bin', 'crankdex.cjs')
for (const [name, bytes] of Object.entries(
  unzipSync(fs.readFileSync('dist/portable/Crankdex-Plugin.zip')),
)) {
  const file = path.join(root, name)
  assert(file.startsWith(root + path.sep))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, bytes)
}
const run = (...args) =>
  promisify(execFile)(process.execPath, [entry, ...args], { cwd: root, timeout: 10000 })
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }))

test('USB ticket, key rotation, storage rollback and exact project roots', () => {
  assert(allowed(cfg, project))
  assert(!allowed(cfg, other))
  assert(!allowed(cfg, 'My app'))
  assert(privateIP('172.31.4.2'))
  assert(!privateIP('172.32.1.1'))
  assert(!privateIP('127.0.0.1'))
  const ticket = path.join(disk, 'Data', 'dev.diefferson.crankdex', 'crankdex.pair')
  assert.throws(() => pair(cfg, tmp, '10.0.0.8'))
  assert.throws(() =>
    pair(cfg, disk, '10.0.0.8', () => {
      throw Error('disk')
    }),
  )
  assert(!fs.existsSync(ticket))
  pair(cfg, disk, '10.0.0.8')
  const key = load().key
  assert.equal(fs.readFileSync(ticket, 'utf8'), 'CD2 10.0.0.8 pt ' + key + '\n')
  pair(cfg, disk, '10.0.0.8')
  assert.notEqual(load().key, key)
  if (process.platform !== 'win32') assert.equal(fs.statSync(state).mode & 0o077, 0)
  save(cfg)
})

test('private setup rejects other origins, hides credentials and requires confirmation', async (t) => {
  const { url, server } = await wizard(
    'playdate_setup',
    false,
    fs.readFileSync('bridge/setup.html'),
  )
  t.after(() => server.close())
  const { origin, hash } = new URL(url)
  const headers = { origin, authorization: 'Bearer ' + hash.slice(1) }
  const post = (route, h, body) =>
    fetch(origin + route, { method: 'POST', headers: h, body: JSON.stringify(body) })
  assert.equal((await post('/state', {})).status, 403)
  assert.equal((await post('/state', { ...headers, origin: 'https://example.org' })).status, 403)
  const data = await (await post('/state', headers)).json()
  assert.equal(data.version, version)
  assert.equal(data.config.allProjects, false)
  assert.equal((await post('/manage', headers, { action: 'apply', allProjects: true })).status, 400)
  assert(!load().allProjects)
  assert(!JSON.stringify(data).includes(cfg.key))
  assert(!data.config.token)
  assert.equal((await post('/manage', headers, { action: 'uninstall' })).status, 400)
  assert.equal(load().key, cfg.key)
})

test('all projects is explicit, reversible and supports new folders without another setup', () => {
  assert.throws(() => projectScope({ projects: [] }))
  assert.throws(() => projectScope({ projects: [], allProjects: 'true' }))
  const all = projectScope({ allProjects: true, projects: [] }, cfg)
  assert.deepEqual(all.projects, cfg.projects)
  assert.deepEqual(projectScope({ allProjects: true }).projects, [])
  assert(allowed(all, other))
  assert(!allowed(all, 'relative'))
  assert(!allowed(all, path.join(tmp, 'missing')))
  const later = path.join(other, 'worktree')
  fs.mkdirSync(later)
  assert(allowed(all, later))
  const selected = projectScope({ ...all, allProjects: false })
  assert(allowed(selected, project))
  assert(!allowed(selected, other))
  assert(!allowed(selected, later))
  const db = new Sessions({ ...cfg, ...all }, null)
  for (const [i, folder] of [project, other, later].entries()) {
    const log = path.join(tmp, 'scope-' + i + '.jsonl')
    fs.writeFileSync(log, fixture(folder).replace(thread, thread.slice(0, -1) + i))
    db.update(log)
  }
  const bridge = new Bridge({ ...cfg, ...all }, db)
  const messages = []
  bridge.open((msg) => messages.push(msg), true)
  const status = () => bridge.request({ tool: 'status' })
  assert.equal(status().all_projects, true)
  assert.equal(status().snapshot_sessions, 3)
  assert.equal(status().snapshot_projects, 3)
  assert(!JSON.stringify(messages).includes(JSON.stringify(other).slice(1, -1)))
  assert.equal(bridge.request({ tool: 'playdate_notify', project: other, message: 'OK' },
    new AbortController().signal).status, 'queued')
  bridge.close()
  assert.equal(status().snapshot_sessions, 0)
})

test('app diagnostics follow only the authenticated connection, including older devices', () => {
  const bridge = new Bridge(cfg, new Sessions(cfg, null))
  const status = () => bridge.request({ tool: 'status' })
  const metadata = () => [status().app_version, status().app_build]
  assert.deepEqual(metadata(), [null, null])
  bridge.open(() => {}, false, '0.2.3', 4)
  assert.deepEqual(metadata(), ['0.2.3', 4])
  assert.equal(status().version, version)
  bridge.close()
  assert.deepEqual(metadata(), [null, null])
  bridge.open(() => {}, true)
  assert.equal(status().input_available, true)
  assert.deepEqual(metadata(), [null, null])
  bridge.close()
  bridge.open(() => {}, true, '1.0\ninvalid', -1)
  assert.deepEqual(metadata(), [null, null])
  bridge.close()
})

test('sessions isolate same-named projects and reject stale and duplicate choices', async () => {
  fs.writeFileSync(file, fixture(project))
  const denied = path.join(sessions, 'rollout-denied.jsonl')
  fs.writeFileSync(denied, fixture(other))
  const queued = []
  const db = new Sessions(cfg, (...args) => queued.push(args))
  db.update(file)
  db.update(denied)
  assert.equal(db.items.size, 1)
  assert.equal(db.snapshot().sessions[0].needsReply, true)
  assert.equal(db.history(thread).messages.length, 2)
  assert(!decision(thread, 'id', '```\n' + card + '\n```'))
  let event
  db.sync((m) => (event = m))
  assert.deepEqual(event.options, ['First', 'Second'])
  const reply = { id: event.id, source: 'choice', text: 'Second' }
  fs.appendFileSync(file, '\n')
  assert.equal(await db.submit(reply), 'stale')
  db.update(file)
  db.sync((m) => (event = m), thread)
  reply.id = event.id
  assert.equal(await db.submit(reply), 'answered')
  assert.equal(await db.submit(reply), 'stale')
  assert.deepEqual(queued, [[thread, '> Which?\n\nSecond']])
})

test(
  'CD2 over TCP, project-scoped MCP answer, hook, replay and disconnect',
  { timeout: 8000 },
  async (t) => {
    const db = new Sessions(cfg, null)
    const bridge = new Bridge({ ...cfg }, db)
    const server = listenDevice(bridge, '127.0.0.1', 0)
    await once(server, 'listening')
    const sock = net.connect(server.address().port, '127.0.0.1')
    t.after(() => {
      sock.destroy()
      server.close()
    })
    const lines = createInterface({ input: sock })[Symbol.asyncIterator]()
    const line = async () => (await lines.next()).value
    sock.write('00000001\n')
    const challenge = await line()
    assert.match(challenge, /^CD2 [0-9a-f]{32}$/)
    const prefix = Buffer.from(challenge.slice(4) + '00000001', 'hex')
    const key = Buffer.from(cfg.key, 'hex')
    let tx = 0,
      rx = 0
    const decode = async () =>
      JSON.parse(
        Buffer.from(cipher(key, prefix, rx++, false).decrypt(Buffer.from(await line(), 'hex'))),
      )
    const send = (msg) => {
      const raw =
        Buffer.from(
          cipher(key, prefix, tx++, true).encrypt(Buffer.from(JSON.stringify(msg))),
        ).toString('hex') + '\n'
      sock.write(raw)
      return raw
    }
    const hello = Buffer.from(await line(), 'hex')
    assert.throws(() => cipher(Buffer.alloc(32), prefix, 0, false).decrypt(hello))
    assert.equal(
      JSON.parse(Buffer.from(cipher(key, prefix, rx++, false).decrypt(hello))).type,
      'hello',
    )
    const replay = send({ type: 'auth', interactive: true, app_version: '1.2.3-rc.1', app_build: 42 })
    assert.equal((await decode()).type, 'online')
    assert.equal(bridge.request({ tool: 'status' }).app_version, '1.2.3-rc.1')
    assert.equal(bridge.request({ tool: 'status' }).app_build, 42)
    assert.equal((await decode()).type, 'notification')
    assert.equal((await decode()).type, 'session.snapshot')
    const { signal } = new AbortController()
    const ask = { tool: 'ask_playdate', project, question: 'Now?', options: ['Yes', 'No'] }
    assert.equal(bridge.request({ ...ask, project: other }, signal).status, 'project_not_selected')
    const answer = bridge.request(ask, signal)
    const q = await decode()
    send({ type: 'question.respond', id: q.id, text: 'Yes', source: 'choice' })
    assert.equal((await answer).answer, 'Yes')
    assert.equal((await decode()).status, 'answered')
    const h = {
      hook_event_name: 'PermissionRequest',
      tool_name: 'Bash',
      turn_id: 't',
      session_id: 's',
      cwd: project,
      tool_input: { command: 'echo test' },
    }
    assert(!supported({ ...h, tool_input: { command: 'echo\nignored' } }))
    assert.equal(bridge.request({ tool: 'hook', h }, signal).status, 'mac')
    bridge.cfg.approvals = true
    const approval = bridge.request({ tool: 'hook', h }, signal)
    const request = await decode()
    send({ type: 'approval.respond', id: request.id, decision: 'deny' })
    assert.equal((await approval).decision, 'deny')
    assert.equal((await decode()).decision, 'deny')
    const pending = bridge.request(ask, signal)
    await decode()
    sock.write(replay)
    assert.equal((await pending).status, 'disconnected')
    assert.equal(bridge.request({ tool: 'status' }).app_version, null)
    assert.equal(bridge.request({ tool: 'status' }).app_build, null)
  },
)

test(
  'extracted MCP, separate service, authenticated local IPC and shutdown',
  { timeout: 16000 },
  async (t) => {
    const service = spawn(process.execPath, [entry, 'serve'], {
      cwd: root,
      stdio: ['ignore', 'ignore', 'inherit'],
    })
    t.after(() => service.kill())
    let status
    for (const ms of [250, 500, 1000, 2000]) {
      await wait(ms)
      status = JSON.parse((await run('status')).stdout)
      if (status.version) break
    }
    assert.equal(status.version, version)
    assert(status.history_available)
    assert(!status.connected)
    const mcp = spawn(process.execPath, [entry, 'mcp'], {
      cwd: root,
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    t.after(() => mcp.kill())
    const stream = createInterface({ input: mcp.stdout })[Symbol.asyncIterator]()
    const rpc = async (id, method, params = {}) => {
      mcp.stdin.write(JSON.stringify({ id, jsonrpc: '2.0', method, params }) + '\n')
      if (id) return JSON.parse((await stream.next()).value).result
    }
    await rpc(1, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    })
    await rpc(undefined, 'notifications/initialized')
    assert.equal((await rpc(2, 'tools/list')).tools.length, 10)
    const d = await rpc(3, 'tools/call', { name: 'playdate_diagnostics', arguments: {} })
    const diagnostics = JSON.parse(d.content[0].text)
    assert.equal(diagnostics.service_running, true)
    assert.equal(diagnostics.plugin_version, version)
    assert.equal(diagnostics.app_version, null)
    assert.equal(diagnostics.app_build, null)
    assert(!JSON.stringify(d).includes(cfg.key))
    const result = await rpc(4, 'tools/call', {
      name: 'ask_playdate',
      arguments: { project, question: 'Now?' },
    })
    assert.equal(JSON.parse(result.content[0].text).status, 'unavailable')
    mcp.stdin.end()
    const exited = once(service, 'exit')
    assert.equal((await query({ tool: 'stop' })).status, 'stopped')
    assert.equal((await exited)[0], 0)
  },
)

test('voice rejects silence and supports CPU transcription', async () => {
  assert(!audible(Buffer.alloc(32000)))
  if (process.env.TEST_PCM) {
    const text = await transcribe(
      fs.readFileSync(process.env.TEST_PCM),
      'playdate',
      'pt',
      undefined,
      undefined,
      process.env.TEST_MODEL,
    )
    assert.match(text, /plano/i)
  }
})

test('pinned chats follow the sidebar, project grants and live unpins independently of recent chats', async (t) => {
  const sqlite = process.getBuiltinModule('node:sqlite')
  if (!sqlite) return t.skip('No built-in SQLite')
  const codexHome = path.join(tmp, 'sidebar')
  const dir = path.join(codexHome, 'sessions')
  fs.mkdirSync(dir, { recursive: true })
  const id = (i) => thread.slice(0, -3) + String(100 + i)
  for (const i of [1, ...Array.from({ length: 17 }, (_, j) => j + 10)]) {
    const file = path.join(dir, 'rollout-test-' + id(i) + '.jsonl')
    fs.writeFileSync(file, fixture(project).replace(thread, id(i)))
    fs.utimesSync(file, i, i)
  }
  const db = new sqlite.DatabaseSync(path.join(codexHome, 'state_5.sqlite'))
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE thread_sections (id, name);
    INSERT INTO thread_sections VALUES (1, 'Pinned');
    CREATE TABLE threads (id, cwd, source, updated_at, name, title, archived, is_pinned, thread_section_id, section_position);
  `)
  const add = db.prepare("INSERT INTO threads VALUES (?, ?, ?, 5, ?, 'initial', ?, 0, 1, ?)")
  add.run(id(1), project, 'cli', 'Older pin', 0, 2)
  add.run(id(2), project, 'cli', 'First pin', 0, 1)
  add.run(id(3), other, 'cli', 'Outside', 0, 3)
  add.run(id(4), project, 'cli', 'Archived', 1, 4)
  add.run(id(5), project, 'subagent', 'Nested', 0, 5)
  fs.writeFileSync(path.join(codexHome, '.codex-global-state.json'), JSON.stringify({ 'pinned-thread-ids': [id(26)] }))
  const history = new sqlite.DatabaseSync(path.join(codexHome, 'thread_history_1.sqlite'))
  history.exec(`
    CREATE TABLE thread_turns (thread_id, status, rollout_ordinal);
    CREATE TABLE thread_items (thread_id, item_type, item_json, rollout_ordinal);
  `)
  const item = history.prepare('INSERT INTO thread_items VALUES (?, ?, ?, ?)')
  for (const i of [2, 3, 4, 5]) {
    history.prepare("INSERT INTO thread_turns VALUES (?, 'completed', 1)").run(id(i))
    item.run(id(i), 'userMessage', JSON.stringify({ type: 'userMessage', content: [{ type: 'text', text: 'Visible' }] }), 1)
    item.run(id(i), 'commandExecution', '{}', 2)
    item.run(id(i), 'agentMessage', JSON.stringify({ type: 'agentMessage', text: 'Answer' }), 3)
  }
  history.close()
  const chats = new Sessions({ ...cfg, codexHome }, () => {})
  let changed
  const update = new Promise((resolve) => { changed = resolve })
  const stop = chats.watch(changed, assert.fail)
  t.after(() => { stop(); db.close() })
  const { sessions, pinned } = chats.snapshot(true)
  assert.equal(sessions.length, 12)
  assert.deepEqual(pinned.map((p) => p.id), [id(2), id(1)])
  assert.equal(pinned[0].title, 'First pin')
  assert.equal(pinned[1].needsReply, true)
  assert.deepEqual(chats.history(id(2)).messages.map((m) => m.text), ['Visible', 'Answer'])
  assert.equal(new Set([...pinned, ...sessions].map((p) => p.id)).size, 14)
  assert.equal(chats.snapshot().pinned, undefined)
  const alerts = []
  chats.sync((msg) => alerts.push(msg), id(1))
  assert.equal(alerts[0].type, 'question.requested')
  await wait(50)
  db.exec('UPDATE threads SET thread_section_id = NULL')
  await Promise.race([update, wait(5000, null, { ref: false })])
  assert.deepEqual(chats.snapshot(true).pinned, [])
  assert.equal(chats.find(id(2)), undefined)
})
