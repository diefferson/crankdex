// Optional integration with the Playdate SDK simulator and a synthetic 16 kHz PCM sample.
import net from 'node:net'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'

const sdk = path.resolve(process.env.PLAYDATE_SDK_PATH)
const fontSDK = path.resolve(process.env.PLAYDATE_FONT_SDK || '.tools/sdk')
fs.mkdirSync('.local', { recursive: true })
const work = fs.mkdtempSync(path.resolve('.local/demo-'))
const src = path.join(work, 'Source'),
  pdx = path.resolve('.local/SmokeBeta.pdx')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-'))
process.env.CRANKDEX_HOME = temp
const { hex, model, save } = await import('../bridge/state.mjs')
const { listenDevice, control, endpoint } = await import('../bridge/service.mjs')
const { Bridge } = await import('../bridge/core.mjs')
const { Sessions } = await import('../bridge/sessions.mjs')
const project = path.join(fs.realpathSync.native(work), 'catalog')
fs.mkdirSync(project)
const cfg = {
  language: 'en',
  key: hex(32),
  token: hex(32),
  projects: [project],
  approvals: true,
  auto: false,
}
save(cfg)
const db = new Sessions(cfg, null)
for (const [id, status, title, text] of [
  [
    'catalog',
    'running',
    'Check the new search filters',
    'All 24 tests passed. I found one edge case when the search field is empty.',
  ],
  ['weather', 'idle', 'Add a weekly forecast', 'Ready to start.'],
  ['notebook', 'done', 'Fix the export menu', 'The export tests passed.'],
])
  db.items.set(id, {
    id,
    state: status,
    title,
    project: id,
    version: 2,
    messages: [
      { role: 'user', text: title },
      { role: 'assistant', text },
    ],
  })
db.pins.set('weather', { key: 'weather', title: 'Add a weekly forecast' })
fs.copyFileSync(process.env.TEST_MODEL, model, fs.constants.COPYFILE_FICLONE)
fs.mkdirSync('.local/preview', { recursive: true })
fs.cpSync('playdate/Source', src, { recursive: true })
for (const suffix of ['.fnt', '-table-22-22.png']) {
  const name = 'Roobert-11-Medium' + suffix
  fs.copyFileSync(path.join(fontSDK, 'Resources/Fonts/Roobert', name), path.join(src, name))
}
function change(file, from, to) {
  const p = path.join(src, file)
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(from, to))
}
change('pdxinfo', 'dev.diefferson.crankdex', 'dev.diefferson.crankdex.smoke')
change('pairing.lua', 'not privateIPv4(ip)', 'ip~="127.0.0.1" and not privateIPv4(ip)')
change('network.lua', 'net.demo=msg.demo', 'net.demo=true')
fs.writeFileSync(path.join(src, 'crankdex.pair'), 'CD2 127.0.0.1 en ' + cfg.key + '\n', {
  mode: 0o600,
})
fs.appendFileSync(
  path.join(src, 'ui.lua'),
  '\nlocal previewPath=' + JSON.stringify(path.resolve('.local/preview')) + '\n',
)
for (const test of ['render', 'voice', 'simulator'])
  fs.appendFileSync(
    path.join(src, test === 'simulator' ? 'main.lua' : 'ui.lua'),
    '\n' + fs.readFileSync('tests/' + test + '.lua', 'utf8'),
  )
fs.copyFileSync(process.env.TEST_PCM, path.join(src, 'voice.raw'))
fs.copyFileSync(process.env.SIM_EXTENSION, path.join(src, path.basename(process.env.SIM_EXTENSION)))
execFileSync(path.join(sdk, 'bin', 'pdc'), ['-sdkpath', sdk, src, pdx])
const bridge = new Bridge(cfg, db, true)
const ipc = net.createServer((socket) => control(socket, bridge, () => {}))
ipc.listen(endpoint)
await once(ipc, 'listening')
const server = listenDevice(bridge, '127.0.0.1')
await once(server, 'listening')
const connected = new Promise((resolve) => {
  const open = bridge.open.bind(bridge)
  bridge.open = (...args) => {
    open(...args)
    resolve()
  }
})
const mcp = spawn(process.execPath, ['plugins/crankdex/bin/crankdex.cjs', 'mcp'], {
  stdio: ['pipe', 'pipe', 'inherit'],
})
const messages = createInterface({ input: mcp.stdout })[Symbol.asyncIterator]()
async function rpc(id, method, params) {
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  if (id) return JSON.parse((await messages.next()).value).result
}
const sim = spawn(process.env.SIMULATOR, [pdx], { stdio: 'inherit' })
try {
  const signal = AbortSignal.timeout(65000)
  await Promise.race([
    connected,
    sleep(25000, null, { ref: false }).then(() => {
      throw Error('No Playdate authentication')
    }),
  ])
  await sleep(2500)
  const denied = await bridge.request(
    {
      tool: 'hook',
      h: {
        cwd: project,
        turn_id: 't',
        session_id: 'catalog',
        tool_name: 'Bash',
        hook_event_name: 'PermissionRequest',
        tool_input: {
          command: 'npm test',
          description: 'Demo only. No command will run.',
        },
      },
    },
    signal,
  )
  assert.equal(denied.decision, 'deny', JSON.stringify(denied))
  await sleep(1000)
  await rpc(1, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'sim', version: '1' },
  })
  await rpc(undefined, 'notifications/initialized', {})
  const diagnostic = await rpc(3, 'tools/call', { name: 'playdate_diagnostics', arguments: {} })
  const health = JSON.parse(diagnostic.content[0].text)
  const info = fs.readFileSync(path.join(src, 'pdxinfo'), 'utf8')
  assert.equal(health.app_version, info.match(/^version=(.+)$/m)[1])
  assert.equal(health.app_build, Number(info.match(/^buildNumber=(\d+)/m)[1]))
  assert.equal(health.app_version, health.plugin_version)
  assert.equal(health.snapshot_sessions, 2)
  assert.equal(health.snapshot_pinned, 1)
  console.log('Playdate metadata verified via MCP', health.app_version, health.app_build)
  const result = await rpc(2, 'tools/call', {
    name: 'ask_playdate',
    arguments: {
      project,
      question: 'Should I add a test for empty searches before I update the filters?',
      options: ['Add the test', 'Update filters first'],
    },
  })
  const answer = JSON.parse(result.content[0].text)
  assert.equal(answer.source, 'voice')
  assert.match(answer.answer, /test/i)
  console.log('MCP → Playdate → CD2 → Whisper → Playdate → MCP OK')
} finally {
  mcp.stdin.end()
  sim.kill()
  setTimeout(() => {
    if (sim.exitCode === null && sim.signalCode === null) sim.kill('SIGKILL')
  }, 3000).unref()
  ipc.close(() => fs.rmSync(temp, { recursive: true, force: true }))
  server.peer?.destroy()
  server.close()
}
