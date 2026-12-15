import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { isIPv4 } from 'node:net'
import manifest from '../plugins/crankdex/plugin.json' with { type: 'json' }

export const version = manifest.version
export const hex = (size = 16) => randomBytes(size).toString('hex')
export const digest = (data) => createHash('sha256').update(data).digest('hex')
export const windows = process.platform === 'win32'
export const state = path.resolve(
  process.env.CRANKDEX_HOME ||
    (windows
      ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'Crankdex')
      : path.join(
          process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'),
          'crankdex',
        )),
)
export const settingsFile = path.join(state, 'settings.json')
export const model = path.join(state, 'ggml-small.bin')
export const defaultHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
export const validText = (value, limit = 3000) =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  !value.includes('\0') &&
  Buffer.byteLength(value) <= limit
export function clip(value, n) {
  const bytes = Buffer.from(String(value ?? ''))
  if (bytes.length <= n) return bytes.toString()
  while ((bytes[n] & 192) === 128) n--
  return bytes.toString('utf8', 0, n)
}
export function privateIP(ip) {
  if (!isIPv4(ip)) return false
  const [a, b] = ip.split('.').map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}
export function networks() {
  return Object.entries(os.networkInterfaces()).flatMap(([name, rows]) =>
    (rows || [])
      .filter((row) => !row.internal && privateIP(row.address))
      .map((row) => ({ name, ip: row.address })),
  )
}
export function directory(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p) || (windows && !/^[A-Za-z]:[\\/]/.test(p)))
    throw Error('folder')
  const full = fs.realpathSync.native(p)
  if (!fs.statSync(full).isDirectory()) throw Error('folder')
  return full
}
export function allowed(cfg, p) {
  try {
    const requested = directory(p)
    return cfg.allProjects === true || cfg.projects.some((root) => path.relative(root, requested) === '')
  } catch {
    return false
  }
}
export function prepare() {
  fs.mkdirSync(state, { recursive: true, mode: 0o700 })
  const info = fs.lstatSync(state)
  if (!info.isDirectory() || (!windows && (info.uid !== process.getuid() || info.mode & 0o077)))
    throw Error('private_state')
}
export function load() {
  try {
    const info = fs.lstatSync(settingsFile)
    if (!info.isFile() || (!windows && (info.mode & 0o077 || info.uid !== process.getuid())))
      throw Error('private_state')
    return JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
}
export function atomic(file, data) {
  const tmp = file + '.' + hex(8) + '.tmp'
  try {
    fs.writeFileSync(tmp, data, { mode: 0o600, flag: 'wx', flush: true })
    fs.renameSync(tmp, file)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
export function save(config) {
  prepare()
  atomic(settingsFile, JSON.stringify(config))
}
function validateDisk(disk) {
  const root = directory(disk)
  if (path.relative(root, path.resolve(disk)) || fs.lstatSync(disk).isSymbolicLink())
    throw Error('disk')
  for (const name of ['Games', 'Data']) {
    if (!fs.lstatSync(path.join(root, name)).isDirectory()) throw Error('disk')
  }
  return root
}
export function disks() {
  const roots = []
  if (windows) {
    for (const letter of 'DEFGHIJKLMNOPQRSTUVWXYZAB') roots.push(letter + ':\\')
  } else {
    const user = os.userInfo().username
    for (const base of ['/media/' + user, '/run/media/' + user, '/media', '/mnt', '/Volumes']) {
      try {
        for (const name of fs.readdirSync(base))
          if (/^playdate/i.test(name)) roots.push(path.join(base, name))
      } catch {}
    }
  }
  return roots.filter((root) => {
    try {
      validateDisk(root)
      return true
    } catch {
      return false
    }
  })
}
export function pair(cfg, disk, ip, persist = save) {
  if (!privateIP(ip) || !['pt', 'en'].includes(cfg.language)) throw Error('network')
  const root = validateDisk(disk)
  const folder = path.join(root, 'Data', 'dev.diefferson.crankdex')
  fs.mkdirSync(folder, { recursive: true })
  if (!fs.lstatSync(folder).isDirectory() || path.relative(folder, directory(folder)))
    throw Error('disk')
  const key = hex(32)
  const ticket = path.join(folder, 'crankdex.pair')
  const line = `CD2 ${ip} ${cfg.language} ${key}\n`
  atomic(ticket, line)
  try {
    if (fs.readFileSync(ticket, 'utf8') !== line) throw Error('verify')
    persist({ ...cfg, key })
  } catch (e) {
    fs.rmSync(ticket, { force: true })
    throw e
  }
}
export function executable(name) {
  const base = windows ? name + '.exe' : name
  const entries = (process.env.PATH || '').split(path.delimiter)
  for (const entry of entries) {
    if (!path.isAbsolute(entry)) continue
    const file = path.join(entry, base)
    try {
      if (!fs.statSync(file).isFile()) continue
      fs.accessSync(file, fs.constants.X_OK)
      return file
    } catch {}
  }
  return ''
}
