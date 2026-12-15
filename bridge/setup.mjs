import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  defaultHome,
  directory,
  disks,
  executable,
  hex,
  load,
  model,
  networks,
  pair,
  prepare,
  save,
  settingsFile,
  state,
  version,
  windows,
} from './state.mjs'
import { downloadModel } from './voice.mjs'
import { query, start } from './service.mjs'

function publicConfig(cfg) {
  return {
    projects: cfg?.projects || [],
    allProjects: cfg?.allProjects === true,
    codexHome: cfg?.codexHome || defaultHome,
    language: cfg?.language || '',
    interface: cfg?.interface || '',
    approvals: !!cfg?.approvals,
    voice: !!cfg?.voice,
    paired: !!cfg?.key,
    auto: cfg?.auto ?? true,
  }
}
export function projectScope(data, current) {
  if (data.allProjects === true) {
    // Keep the last explicit selection for switching back, even if a folder moved.
    return { allProjects: true, projects: current?.projects || [] }
  }
  if (!Array.isArray(data.projects) || !data.projects.length) throw Error('folder')
  return { allProjects: false, projects: [...new Set(data.projects.map(directory))] }
}
export async function configure(data) {
  const current = load()
  const { action } = data
  if (data.confirm !== true) throw Error('confirm')
  if (['stop', 'unpair', 'uninstall'].includes(action)) {
    if (!current) return { status: 'done' }
    await query({ tool: 'stop' })
    if (action === 'uninstall') {
      for (const file of fs.readdirSync(state)) {
        if (
          file === path.basename(model) ||
          file === path.basename(settingsFile) ||
          /^choice-[0-9a-f]{32}$/.test(file)
        )
          fs.rmSync(path.join(state, file), { force: true })
      }
    } else save({ ...current, active: false, key: action === 'unpair' ? null : current.key })
    return { status: 'done' }
  }
  if (!['pair', 'apply'].includes(action)) throw Error('action')
  const network = networks().find((n) => n.name === data.interface)
  if (!network) throw Error('network')
  if (!['pt', 'en'].includes(data.language)) throw Error('folder')
  const codexHome = directory(data.codexHome)
  directory(path.join(codexHome, 'sessions'))
  const cfg = {
    language: data.language,
    codexHome,
    ...projectScope(data, current),
    interface: data.interface,
    approvals: data.approvals === true,
    auto: data.auto === true,
    active: true,
    voice: data.voice === true,
    token: hex(32),
    key: current?.key,
  }
  if (action === 'apply' && !current?.key) throw Error('pair')
  if (cfg.voice) {
    if (!executable('whisper-cli')) throw Error('whisper')
    try {
      await downloadModel()
    } catch {
      throw Error('download')
    }
  }
  if (load()?.token !== current?.token) throw Error('refresh')
  if (current?.active) await query({ tool: 'stop' })
  try {
    if (action === 'pair') pair(cfg, data.disk, network.ip)
    else save(cfg)
  } catch {
    if (current?.active) await start()
    throw Error('disk')
  }
  await sleep(200)
  const status = await start()
  return { status: status.version ? 'saved' : 'offline', ip: network.ip }
}
export async function wizard(mode, open, page) {
  prepare()
  const token = hex(32)
  let origin,
    busy = false
  const server = http.createServer(async (req, res) => {
    const reply = (code, data) => {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    res.setHeader('Referrer-Policy', 'no-referrer')
    if ('http://' + req.headers.host !== origin) return reply(403, {})
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(page)
    }
    if (
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      req.headers.authorization !== 'Bearer ' + token
    )
      return reply(403, {})
    try {
      if (req.url === '/state')
        return reply(200, {
          version,
          mode,
          config: publicConfig(load()),
          networks: networks(),
          disks: disks(),
          whisper: !!executable('whisper-cli'),
          health: await query({ tool: 'status' }),
        })
      if (req.url !== '/manage' || busy) return reply(409, { error: 'busy' })
      busy = true
      try {
        let body = ''
        req.setEncoding('utf8')
        for await (const chunk of req) {
          body += chunk
          if (body.length > 16384) throw Error('size')
        }
        reply(200, await configure(JSON.parse(body)))
      } finally {
        busy = false
      }
    } catch (e) {
      const errors = [
        'pair',
        'network',
        'folder',
        'disk',
        'whisper',
        'download',
        'private_state',
        'refresh',
      ]
      reply(400, { error: errors.includes(e.message) ? e.message : 'invalid' })
    }
  })
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  )
  origin = 'http://127.0.0.1:' + server.address().port
  const url = origin + '/#' + token
  setTimeout(() => server.close(), 900000).unref()
  if (open) {
    const [file, args] = windows
      ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]]
    execFile(file, args, { windowsHide: true }, () => {})
  }
  return { url, server }
}
