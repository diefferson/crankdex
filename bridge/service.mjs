import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  state,
  windows,
  hex,
  digest,
  prepare,
  load,
  model,
  networks,
  privateIP,
  executable,
} from './state.mjs'
import { verifyModel } from './voice.mjs'
import { Bridge } from './core.mjs'
import { Sessions } from './sessions.mjs'
import { attach } from './wire.mjs'

export const endpoint = windows
  ? '\\\\.\\pipe\\crankdex-' + digest(state).slice(0, 32)
  : path.join(state, 'bridge.sock')
const offline = {
  status: 'unavailable',
  app_version: null,
  app_build: null,
  connected: false,
  input_available: false,
  voice_available: false,
}
const proof = (token, message) => createHmac('sha256', token).update(message).digest('hex')
function lines(socket, receive) {
  let buf = ''
  socket.setEncoding('utf8')
  socket.on('error', () => socket.destroy())
  socket.on('data', (chunk) => {
    buf += chunk
    if (buf.length > 65536) return socket.destroy()
    let end
    try {
      while ((end = buf.indexOf('\n')) >= 0) {
        const message = JSON.parse(buf.slice(0, end))
        buf = buf.slice(end + 1)
        receive(message)
      }
    } catch {
      socket.destroy()
    }
  })
}
const write = (s, data) => s.write(JSON.stringify(data) + '\n')

// Authenticate both endpoints before disclosing commands or chat text.
export function query(req, signal) {
  const cfg = load()
  if (!cfg?.token || signal?.aborted) return Promise.resolve(offline)
  return new Promise((resolve) => {
    const socket = net.connect(endpoint)
    const close = () => socket.destroy()
    const nonce = hex()
    signal?.addEventListener('abort', close, { once: true })
    socket.on('close', () => {
      signal?.removeEventListener('abort', close)
      resolve(offline)
    })
    socket.setTimeout(1600, close)
    socket.on('connect', () => write(socket, { nonce }))
    let verified = false
    lines(socket, (msg) => {
      if (verified) {
        resolve(msg)
        close()
        return
      }
      if (!msg.challenge || msg.proof !== proof(cfg.token, nonce + msg.challenge)) return close()
      verified = true
      socket.setTimeout(req.tool === 'ask_playdate' ? 125000 : req.tool === 'hook' ? 31000 : 3500)
      write(socket, { req, proof: proof(cfg.token, msg.challenge + nonce + JSON.stringify(req)) })
    })
  })
}
export function control(socket, bridge, shutdown) {
  const abort = new AbortController()
  const token = bridge.cfg.token,
    challenge = hex()
  let nonce,
    used = false
  socket.on('close', () => abort.abort())
  socket.setTimeout(2500, () => socket.destroy())
  lines(socket, (msg) => {
    if (used) return socket.destroy()
    if (!nonce) {
      if (!/^[0-9a-f]{32}$/.test(msg.nonce)) return socket.destroy()
      nonce = msg.nonce
      return write(socket, { challenge, proof: proof(token, nonce + challenge) })
    }
    used = true
    if (msg.proof !== proof(token, challenge + nonce + JSON.stringify(msg.req)))
      return socket.destroy()
    socket.setTimeout(125000)
    if (msg.req.tool === 'stop') {
      write(socket, { status: 'stopped' })
      socket.end()
      return shutdown()
    }
    Promise.resolve(bridge.request(msg.req, abort.signal))
      .then((result) => {
        if (!socket.destroyed) {
          write(socket, result)
          socket.end()
        }
      })
      .catch(() => socket.destroy())
  })
}
export function listenDevice(bridge, ip, port = 7341) {
  const server = net.createServer((socket) => {
    if (server.peer || !(privateIP(socket.remoteAddress) || ip === '127.0.0.1'))
      return socket.destroy()
    server.peer = socket
    let last = Date.now()
    const tick = setInterval(() => {
      if (Date.now() - last > 42000) return socket.destroy()
      if (bridge.send) {
        bridge.send({ type: 'ping' })
        if (bridge.interactive) bridge.sessions.sync(bridge.send)
      }
    }, 15000)
    socket.once('close', () => {
      server.peer = null
      clearInterval(tick)
    })
    attach(socket, Buffer.from(bridge.cfg.key, 'hex'), {
      open: (...args) => bridge.open(...args),
      receive: (msg) => {
        last = Date.now()
        bridge.receive(msg)
      },
      close: () => bridge.close(),
    })
  })
  server.on('error', (e) => {
    bridge.network = e.code === 'EADDRINUSE' ? 'port_busy' : 'unavailable'
  })
  server.listen(port, ip, () => {
    bridge.network = 'ready'
  })
  return server
}
export async function serve() {
  prepare()
  const cfg = load()
  if (!cfg?.active || !cfg.token || !/^[a-f0-9]{64}$/.test(cfg.key)) throw Error('pair')
  const sessions = new Sessions(cfg)
  const bridge = new Bridge(cfg, sessions)
  let listener,
    watch,
    networkTimer,
    bound,
    closed = false
  const ipc = net.createServer((s) => control(s, bridge, shutdown))
  function shutdown() {
    if (closed) return
    closed = true
    ipc.close()
    clearInterval(networkTimer)
    watch?.()
    listener?.peer?.destroy()
    listener?.close()
    setTimeout(() => process.exit(0), 150).unref()
  }
  // Only remove a stale Unix socket after an explicit ECONNREFUSED.
  if (!windows && fs.existsSync(endpoint)) {
    if (!fs.lstatSync(endpoint).isSocket()) throw Error('socket')
    const stale = await new Promise((resolve) => {
      const s = net.connect(endpoint, () => {
        s.destroy()
        resolve(false)
      })
      s.once('error', (e) => resolve(e.code === 'ECONNREFUSED'))
    })
    if (!stale) return
    fs.rmSync(endpoint, { force: true })
  }
  await new Promise((resolve, reject) => ipc.once('error', reject).listen(endpoint, resolve))
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  try {
    watch = sessions.watch(
      () => bridge.refresh(),
      () => {
        bridge.watching = false
      },
    )
    bridge.watching = true
  } catch {
    bridge.watching = false
  }
  if (cfg.voice && executable('whisper-cli')) {
    try {
      await verifyModel(model)
      bridge.voice = true
    } catch {}
  }
  if (closed) return
  function bind() {
    const ip = networks().find((row) => row.name === cfg.interface)?.ip
    if (ip === bound && (!ip || listener?.listening)) return
    listener?.peer?.destroy()
    listener?.close()
    bound = ip
    bridge.network = 'offline'
    listener = ip ? listenDevice(bridge, ip) : undefined
  }
  bind()
  networkTimer = setInterval(bind, 5000)
}
export function detach(action, ...args) {
  const child = spawn(process.execPath, [process.argv[1], action, ...args], {
    stdio: 'ignore',
    detached: true,
    windowsHide: true,
    cwd: state,
  })
  child.on('error', () => {})
  child.unref()
}
export async function start() {
  const cfg = load()
  if (!cfg?.active || !cfg.key) return offline
  const current = await query({ tool: 'status' })
  if (current.version) return current
  detach('serve')
  for (const delay of [150, 350, 750, 1500, 3000]) {
    await sleep(delay)
    const result = await query({ tool: 'status' })
    if (result.version) return result
  }
  return offline
}
