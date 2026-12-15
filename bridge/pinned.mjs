// Codex desktop stores the sidebar separately from session rollouts. Read only
// the selected profile, and never let an unavailable schema break Recent.
import fs from 'node:fs'
import path from 'node:path'
import { allowed, clip } from './state.mjs'

const idPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export const pinLimit = 32
const legacy = '.codex-global-state.json'

function databaseFile(home, kind) {
  const file = fs.readdirSync(home)
    .filter((f) => f.startsWith(kind + '_') && /^\d+\.sqlite$/.test(f.slice(kind.length + 1)))
    .sort((a, b) => parseInt(b.slice(kind.length + 1)) - parseInt(a.slice(kind.length + 1)))[0]
  return file ? path.join(home, file) : null
}

function database(home, kind, read) {
  const full = databaseFile(home, kind)
  if (!full) return null
  if (!fs.lstatSync(full).isFile()) return null
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(full, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    return read(db)
  } finally {
    db.close()
  }
}

export function readPins(cfg) {
  const rows = database(cfg.codexHome, 'state', (db) => {
    const columns = new Set(db.prepare('PRAGMA table_info(threads)').all().map((c) => c.name))
    const section = columns.has('thread_section_id') && columns.has('section_position') &&
      db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_sections'").get()
    if (!section && !columns.has('is_pinned')) return null
    // The legacy flag can be zero even for every member of the Pinned section.
    const where = []
    if (columns.has('is_pinned')) where.push('t.is_pinned = 1')
    if (section) where.push("lower(s.name) IN ('pinned','fixadas','fixados')")
    return db.prepare(`
      SELECT t.id, t.cwd, t.source, t.updated_at,
             ${columns.has('name') ? 't.name' : 'NULL'} AS name, t.title
      FROM threads t
      ${section ? 'LEFT JOIN thread_sections s ON s.id = t.thread_section_id' : ''}
      WHERE t.archived = 0 AND (${where.join(' OR ')})
      ORDER BY ${section ? 't.section_position IS NULL, t.section_position,' : ''} t.updated_at DESC, t.id
    `).all()
  })
  if (rows) return rows.filter((r) =>
    idPattern.test(r.id) && !String(r.source).includes('subagent') && allowed(cfg, r.cwd))
  // Old JSON profiles supply IDs only. Session metadata must still authorize each root.
  const file = path.join(cfg.codexHome, legacy)
  if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) return []
  const ids = JSON.parse(fs.readFileSync(file, 'utf8'))['pinned-thread-ids']
  return Array.isArray(ids) ? [...new Set(ids)].filter((id) => idPattern.test(id)).map((id) => ({ id })) : []
}

export function watchPins(home, refresh) {
  // Directory change events can miss in-place writes to SQLite on macOS.
  // Watch file metadata, including the write-ahead log between checkpoints.
  const state = databaseFile(home, 'state')
  const paths = [path.join(home, legacy)]
  if (state) paths.push(state, state + '-wal')
  let timer
  function changed(current, previous) {
    if (!current.nlink && !previous.nlink) return
    timer ??= setTimeout(() => {
      timer = null
      refresh()
    }, 150)
  }
  for (const file of paths) fs.watchFile(file, { interval: 1000, persistent: false }, changed)
  return () => {
    clearTimeout(timer)
    for (const file of paths) fs.unwatchFile(file, changed)
  }
}

// A paginated Codex chat may have no rollout file. Only recover the visible
// user and assistant text, never tool payloads, commands, or reasoning.
export function projectedChat(cfg, row) {
  if (!row.cwd || !allowed(cfg, row.cwd)) return null
  return database(cfg.codexHome, 'thread_history', (db) => {
    const turn = db.prepare('SELECT status FROM thread_turns WHERE thread_id=? ORDER BY rollout_ordinal DESC LIMIT 1').get(row.id)
    const items = db.prepare(`SELECT item_json FROM thread_items
      WHERE thread_id=? AND item_type IN ('userMessage','agentMessage')
      ORDER BY rollout_ordinal DESC LIMIT 160`).all(row.id)
    if (!items.length) return null
    const state = { completed: 'done', interrupted: 'stopped', failed: 'failed', inProgress: 'running' }
    return {
      id: row.id, root: row.cwd, project: clip(path.basename(row.cwd), 48),
      title: clip(row.name || row.title, 88), modified: row.updated_at * 1000,
      state: state[turn?.status] || 'idle', items: items.reverse().map((r) => JSON.parse(r.item_json)),
    }
  })
}
