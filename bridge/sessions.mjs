import fs from 'node:fs'
import path from 'node:path'
import { execFile, spawnSync } from 'node:child_process'
import { allowed, clip, digest, executable, hex, state, validText, windows } from './state.mjs'
import { pinLimit, projectedChat, readPins, watchPins } from './pinned.mjs'

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const recent = (a, b) => b.modified - a.modified
const marker = (key) => path.join(state, 'choice-' + key)
export function decision(thread, id, body) {
  if (!uuid.test(thread) || !body.includes(':::question_for_user')) return
  let fence = '',
    found = false,
    title = '',
    details = ''
  const options = []
  for (let line of body.split('\n')) {
    line = line.trim()
    if (fence) {
      if (line.startsWith(fence)) fence = ''
      continue
    }
    if (/^(```|~~~)/.test(line)) {
      fence = line.slice(0, 3)
      continue
    }
    if (!found) {
      found = /^:::question_for_user(?:\{[^{}]*\})?$/.test(line)
      continue
    }
    if (!line) continue
    if (line === ':::') {
      if (title && options.length >= 2 && validText(title + details, 1600))
        return {
          key: digest([thread, id || '', body].join('\0')).slice(0, 32),
          title,
          details,
          options,
        }
      return
    }
    if (!title) {
      title = line.replace(/^#+/, '').trim()
      continue
    }
    const option = line.match(/^(\d+)[.)]\s+(.+)$/)
    if (!option) {
      details += ' ' + line.replace(/^[_*]+|[_*]+$/g, '')
      continue
    }
    const label = option[2].replace(/^\*+|\*+$/g, '').trim()
    if (String(options.length + 1) !== option[1] || !validText(label, 200) || options.length === 6)
      return
    options.push(label)
    details += '\n' + option[1] + '. ' + label
  }
}
function consume(cfg, s, record) {
  const p = record.payload || {}
  if (record.type === 'session_meta') {
    if (
      s.id ||
      !allowed(cfg, p.cwd) ||
      !p.id ||
      JSON.stringify(p.source || '').includes('subagent')
    )
      return false
    s.id = clip(p.id, 64)
    s.root = p.cwd
    s.project = clip(path.basename(p.cwd), 48)
  } else if (!s.id) return false
  if (record.type === 'event_msg') {
    const status = new Map([
      ['task_started', 'running'],
      ['task_complete', 'done'],
      ['task_failed', 'failed'],
      ['turn_aborted', 'stopped'],
    ]).get(p.type)
    if (status) {
      s.state = status
      if (status !== 'done') s.card = null
    }
  }
  if (
    record.type !== 'response_item' ||
    p.type !== 'message' ||
    !['user', 'assistant'].includes(p.role)
  )
    return true
  s.card = null
  const user = p.role === 'user'
  if (!user && p.phase && !['commentary', 'final_answer'].includes(p.phase)) return true
  const parts = (p.content || []).filter(
    (c) => c.type === (user ? 'input_text' : 'output_text') && typeof c.text === 'string',
  )
  if (!user && p.phase !== 'commentary')
    s.card = decision(s.id, p.id, parts.map((c) => c.text).join(''))
  for (const part of parts) {
    let text = part.text.trim()
    if (!text) continue
    if (user) {
      if (
        /^(# AGENTS\.md|<(environment_context|permissions instructions|INSTRUCTIONS|user_instructions|turn_aborted|skill|app_context)>)/.test(
          text,
        )
      )
        continue
      s.title = clip(text.replace(/\s+/g, ' '), 88)
    }
    while (text) {
      const chunk = clip(text, 1350)
      s.messages.push({ role: p.role, text: chunk })
      text = text.slice(chunk.length)
      s.version++
    }
    s.messages = s.messages.slice(-160)
  }
  return true
}
function queueCommand(cfg) {
  const cli = process.env.CRANKDEX_CODEX || executable('codex')
  const candidates = cli && path.isAbsolute(cli) ? [[cli, []]] : []
  // npm on Windows normally exposes a .cmd shim. Launch its JS entry without a shell.
  if (windows)
    for (const dir of (process.env.PATH || '').split(';')) {
      if (!path.isAbsolute(dir)) continue
      const file = path.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
      if (fs.existsSync(file)) candidates.push([process.execPath, [file]])
    }
  const opts = { windowsHide: true, env: { ...process.env, CODEX_HOME: cfg.codexHome } }
  for (const [file, args] of candidates) {
    const check = spawnSync(file, [...args, 'queue', '--help'], {
      ...opts,
      timeout: 3000,
      encoding: 'utf8',
    })
    if (
      check.status !== 0 ||
      !check.stdout.includes('--thread') ||
      !check.stdout.includes('--message')
    )
      continue
    return (id, text) =>
      new Promise((resolve, reject) =>
        execFile(
          file,
          [...args, 'queue', '--thread', id, '--message', text],
          { ...opts, timeout: 6000 },
          (e) => (e ? reject(e) : resolve()),
        ),
      )
  }
}
export class Sessions {
  items = new Map()
  pins = new Map()
  rollouts = new Map()
  visible = new Map()
  dismissed = new Set()
  constructor(cfg, enqueue = queueCommand(cfg)) {
    this.cfg = cfg
    this.enqueue = enqueue
  }
  update(file, loadingPin = false) {
    const prior = this.items.get(file)
    let fd
    try {
      const st = fs.lstatSync(file)
      if (!st.isFile()) return this.items.delete(file)
      const s =
        prior &&
        prior.offset <= st.size &&
        prior.ino === st.ino &&
        (prior.offset !== st.size || prior.modified === st.mtimeMs)
          ? { ...prior, messages: [...prior.messages] }
          : { file, ino: st.ino, offset: 0, messages: [], title: '', state: 'idle', version: 0 }
      if (s.offset === st.size) return false
      fd = fs.openSync(file, 'r')
      let pos = s.offset,
        tail = Buffer.alloc(0)
      const buf = Buffer.allocUnsafe(65536)
      while (pos < st.size) {
        const n = fs.readSync(fd, buf, 0, Math.min(buf.length, st.size - pos), pos)
        if (!n) break
        pos += n
        const block = Buffer.concat([tail, buf.subarray(0, n)])
        let start = 0,
          end
        while ((end = block.indexOf(10, start)) !== -1) {
          let record
          try {
            record = JSON.parse(block.toString('utf8', start, end))
          } catch {}
          if (record && !consume(this.cfg, s, record)) return this.items.delete(file)
          start = end + 1
        }
        tail = block.subarray(start)
        if (tail.length > 16777216) return this.items.delete(file)
      }
      s.offset = pos - tail.length
      if (!s.id || s.offset === prior?.offset) return false
      s.modified = st.mtimeMs
      this.items.set(file, s)
      if (!loadingPin) this.trim()
      return (
        !prior ||
        prior.version !== s.version ||
        prior.state !== s.state ||
        prior.card?.key !== s.card?.key
      )
    } catch {
      return this.items.delete(file)
    } finally {
      if (fd !== undefined) fs.closeSync(fd)
    }
  }
  trim() {
    if (this.items.size <= 32) return
    const regular = [...this.items.values()].filter((s) => !this.pins.has(s.id))
    for (const s of regular.sort(recent).slice(32)) this.items.delete(s.file)
  }
  indexFile(file) {
    const id = path.basename(file).match(/-([0-9a-f-]{36})\.jsonl$/)?.[1]
    if (!id) return
    if (fs.existsSync(file)) this.rollouts.set(id, file)
    else if (this.rollouts.get(id) === file) this.rollouts.delete(id)
  }
  refreshPins() {
    let rows
    try {
      rows = readPins(this.cfg)
    } catch {
      // A busy or incompatible optional database must not stop live chats.
      return false
    }
    const next = new Map()
    for (const row of rows) {
      if (next.size === pinLimit) break
      const file = this.rollouts.get(row.id)
      const key = file || 'pin:' + row.id
      const previous = this.pins.get(row.id)
      if (file) {
        if (!this.items.has(file)) this.update(file, true)
      } else if (!this.items.has(key) || previous?.updated !== row.updated_at) {
        try {
          const projection = projectedChat(this.cfg, row)
          if (!projection) continue
          const { items, ...meta } = projection
          const session = { ...meta, messages: [], version: 0, file: key, projected: true }
          for (const item of items) {
            if (!['userMessage', 'agentMessage'].includes(item.type)) continue
            const user = item.type === 'userMessage'
            const content = user
              ? (item.content || []).filter((c) => c.type === 'text').map((c) => ({ type: 'input_text', text: c.text }))
              : [{ type: 'output_text', text: item.text }]
            consume(this.cfg, session, { type: 'response_item', payload: {
              type: 'message', role: user ? 'user' : 'assistant', phase: item.phase, content,
            } })
          }
          // Queueing a desktop choice requires a verifiable rollout revision.
          session.card = null
          session.version += session.modified
          this.items.set(key, session)
        } catch {
          continue
        }
      }
      const s = this.items.get(key)
      if (!s || s.id !== row.id || (row.cwd && row.cwd !== s.root)) continue
      next.set(row.id, { key, updated: row.updated_at, title: clip(row.name || row.title || '', 88) })
    }
    const changed = JSON.stringify([...this.pins]) !== JSON.stringify([...next])
    this.pins = next
    for (const [key, s] of this.items)
      if (s.projected && next.get(s.id)?.key !== key) this.items.delete(key)
    this.trim()
    return changed
  }
  watch(onChange, onError) {
    const root = path.join(this.cfg.codexHome, 'sessions')
    const match = (file) => /^rollout-.*\.jsonl$/.test(path.basename(file))
    const files = []
    for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !match(entry.name)) continue
      const file = path.join(entry.parentPath, entry.name)
      try {
        this.indexFile(file)
        files.push({ file, modified: fs.statSync(file).mtimeMs })
      } catch {}
    }
    const dirty = new Set()
    const watcher = fs.watch(root, { recursive: true }, (_, name) => {
      if (!name || !match(name)) return
      const file = path.resolve(root, name)
      if (!file.startsWith(root + path.sep)) return
      dirty.add(file)
      this.timer ??= setTimeout(() => {
        this.timer = null
        let changed = false
        let reindex = false
        for (const p of dirty) {
          if (fs.existsSync(p) !== this.items.has(p)) reindex = true
          this.indexFile(p)
          changed = this.update(p) || changed
        }
        dirty.clear()
        if (reindex) changed = this.refreshPins() || changed
        if (changed) onChange()
      }, 180)
    })
    watcher.on('error', onError)
    let stopPins
    try {
      stopPins = watchPins(this.cfg.codexHome, () => {
        if (this.refreshPins()) onChange()
      })
    } catch {}
    this.refreshPins()
    let loaded = 0
    for (const { file } of files.sort(recent)) {
      if (loaded >= 16) break
      if (this.items.has(file)) continue
      this.update(file)
      if (this.items.has(file)) loaded++
    }
    return () => {
      stopPins?.()
      watcher.close()
      clearTimeout(this.timer)
    }
  }
  find(id) {
    return [...this.items.values()].find((s) => s.id === id)
  }
  pending(s) {
    return !!(s?.card && s.state === 'done' && !fs.existsSync(marker(s.card.key)))
  }
  snapshot(tabs = false) {
    const list = [...this.items.values()]
      .filter((s) => s.title)
      .map((s) => ({ ...s, pending: this.pending(s) }))
    list.sort(
      (a, b) =>
        b.pending - a.pending || (b.state === 'running') - (a.state === 'running') || recent(a, b),
    )
    const sessions = []
    const pinned = []
    const canReply = !!this.enqueue
    const result = { type: 'session.snapshot', sessions }
    if (tabs) result.pinned = pinned
    function append(s, dest, name) {
      const { id, project, state, version } = s
      const item = {
        id,
        project,
        state,
        version,
        title: s.pending ? '? ' + clip(s.card.title, 90) : name || s.title,
        needsReply: s.pending && canReply,
      }
      dest.push(item)
      if (Buffer.byteLength(JSON.stringify(result)) > 15000) dest.pop()
    }
    for (const s of list) {
      if (sessions.length >= 12) break
      if (!tabs || !this.pins.has(s.id)) append(s, sessions)
    }
    if (tabs) {
      for (const [id, pin] of this.pins) {
        const s = list.find((item) => item.id === id)
        if (s) append(s, pinned, pin.title)
      }
    }
    return result
  }
  history(id, before = 0) {
    const s = this.find(id),
      result = { type: 'history', id: clip(id, 64), messages: [], before: 0 }
    if (!s) return result
    const base = s.version - s.messages.length
    let i = before > 0 ? Math.max(0, Math.min(before - base, s.messages.length)) : s.messages.length
    let bytes = 0
    while (i > 0 && result.messages.length < 10) {
      bytes += Buffer.byteLength(JSON.stringify(s.messages[i - 1]))
      if (bytes > 12000) break
      result.messages.unshift(s.messages[--i])
    }
    return { ...result, before: i ? base + i : 0, version: s.version, older: before > 0 }
  }
  sync(send, opened) {
    if (!this.enqueue) return
    const keys = new Set()
    for (const [id, offer] of this.visible) {
      const s = this.items.get(offer.file)
      if (this.pending(s) && s.card.key === offer.key && Date.now() < offer.until) {
        keys.add(offer.key)
        continue
      }
      this.visible.delete(id)
      send({ type: 'question.resolved', id, status: 'closed' })
    }
    for (const s of [...this.items.values()].sort(recent)) {
      if (!this.pending(s) || keys.has(s.card.key)) continue
      const { key, title, details, options } = s.card
      if (s.id !== opened && (this.dismissed.has(key) || Date.now() - s.modified > 86400000))
        continue
      const id = 'card-' + hex(12)
      keys.add(key)
      this.visible.set(id, { key, file: s.file, thread: s.id, until: Date.now() + 3600000 })
      const help =
        this.cfg.language === 'pt'
          ? 'A para escolher. Confirme para enviar ao Codex.'
          : 'A to choose. Confirm to queue in Codex.'
      send({
        type: 'question.requested',
        id,
        project: s.project,
        question: title + '\n' + details + '\n\n' + help,
        options,
        voice: true,
        seconds: 3600,
      })
    }
  }
  async submit(msg) {
    const offer = this.visible.get(msg.id)
    if (!offer) return 'stale'
    this.visible.delete(msg.id)
    this.dismissed.add(offer.key)
    if (msg.decision === 'mac') return 'mac'
    const s = this.items.get(offer.file)
    if (
      !this.pending(s) ||
      s.id !== offer.thread ||
      s.card.key !== offer.key ||
      Date.now() >= offer.until ||
      !validText(msg.text) ||
      !['choice', 'voice', 'text'].includes(msg.source) ||
      (msg.source === 'choice' && !s.card.options.includes(msg.text))
    )
      return 'stale'
    try {
      const st = fs.lstatSync(s.file)
      if (!st.isFile() || st.size !== s.offset || st.mtimeMs !== s.modified) return 'stale'
      fs.writeFileSync(marker(offer.key), '', { flag: 'wx', mode: 0o600 })
    } catch {
      return 'stale'
    }
    try {
      await this.enqueue(s.id, '> ' + s.card.title + '\n\n' + msg.text)
      return 'answered'
    } catch (e) {
      if (!e.killed) fs.rmSync(marker(offer.key), { force: true })
      return 'failed'
    }
  }
}
