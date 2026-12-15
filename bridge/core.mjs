import fs from 'node:fs'
import path from 'node:path'
import { allowed, clip, hex, state, validText, version } from './state.mjs'
import { audible, transcribe } from './voice.mjs'
import pt from '../config/replies.json' with { type: 'json' }
import en from '../config/replies-en.json' with { type: 'json' }

export function supported(h) {
  const cmd = h?.tool_input?.command
  return (
    h?.hook_event_name === 'PermissionRequest' &&
    h.tool_name === 'Bash' &&
    validText(h.session_id, 128) &&
    validText(h.turn_id, 128) &&
    validText(h.cwd, 1200) &&
    validText(cmd, 1200) &&
    h.cwd.length + cmd.length <= 1200 &&
    !/[^\x20-\x7e]/.test(h.cwd + cmd)
  )
}

export class Bridge {
  pending = new Map()
  constructor(cfg, sessions, voice = false) {
    this.cfg = cfg
    this.sessions = sessions
    this.voice = voice
    this.test = true
  }
  text(pt, en) {
    return this.cfg.language === 'pt' ? pt : en
  }
  open(send, interactive, appVersion, appBuild, pinnedTabs = false) {
    this.send = send
    this.pinnedTabs = pinnedTabs
    this.interactive = interactive
    // Optional in CD2. Never substitute the host version for an older device.
    this.appVersion =
      typeof appVersion === 'string' && /^\d[0-9A-Za-z.+-]{0,63}$/.test(appVersion)
        ? appVersion
        : null
    this.appBuild = Number.isSafeInteger(appBuild) && appBuild > 0 ? appBuild : null
    send({
      type: 'online',
      demo: false,
      language: this.cfg.language,
      version,
      input: true,
      voice: this.voice,
      replies: this.text(pt, en),
      seed: hex(8),
    })
    if (this.test) {
      send({ type: 'notification', text: this.text('Playdate conectado!', 'Playdate connected!') })
      this.test = false
    }
    this.refresh()
  }
  refresh() {
    if (!this.send) return
    const snapshot = this.sessions.snapshot(this.pinnedTabs)
    this.send(snapshot)
    this.snapshotSessions = snapshot.sessions.length
    const pinned = snapshot.pinned || []
    this.snapshotPinned = pinned.length
    this.snapshotProjects = new Set([...snapshot.sessions, ...pinned].map((s) => this.sessions.find(s.id).root)).size
    if (this.interactive) this.sessions.sync(this.send)
  }
  close() {
    this.cancelAudio()
    this.send = null
    this.appVersion = this.appBuild = null
    this.snapshotSessions = this.snapshotProjects = this.snapshotPinned = 0
    this.sessions.visible.clear()
    this.sessions.dismissed.clear()
    for (const q of this.pending.values()) q.finish({ status: 'disconnected' })
  }
  request(req, signal) {
    const online = !!(this.send && this.interactive)
    if (req.tool === 'status')
      return {
        version,
        app_version: this.appVersion ?? null,
        app_build: this.appBuild ?? null,
        connected: !!this.send,
        input_available: online,
        voice_available: online && this.voice,
        desktop_replies: !!this.sessions.enqueue,
        approvals: this.cfg.approvals,
        pending: this.pending.size,
        network: this.network || 'offline',
        history_available: !!this.watching,
        all_projects: this.cfg.allProjects === true,
        snapshot_sessions: this.snapshotSessions ?? 0,
        snapshot_pinned: this.snapshotPinned ?? 0,
        snapshot_projects: this.snapshotProjects ?? 0,
      }
    const hook = req.tool === 'hook'
    if (!online || signal.aborted) return { status: 'unavailable' }
    if (!allowed(this.cfg, hook ? req.h?.cwd : req.project))
      return { status: 'project_not_selected' }
    if (req.tool === 'playdate_notify' && validText(req.message, 160)) {
      this.send({ type: 'notification', text: req.message.replace(/\s+/g, ' ') })
      return { status: 'queued' }
    }
    const id = hex(12)
    const count = [...this.pending.values()].filter((q) => q.hook === hook).length
    let event
    if (hook) {
      if (!this.cfg.approvals || !supported(req.h) || count >= 6) return { status: 'mac' }
      const { cwd, session_id, tool_input } = req.h
      event = {
        type: 'approval.requested',
        id,
        session: session_id,
        cwd,
        command: tool_input.command,
        reason: clip(tool_input.description, 300),
        seconds: 30,
      }
    } else {
      const options = req.options ?? []
      if (count >= 5) return { status: 'busy' }
      if (
        req.tool !== 'ask_playdate' ||
        !validText(req.question, 1000) ||
        !Array.isArray(options) ||
        options.length > 6 ||
        !options.every((o) => validText(o, 200))
      )
        return { status: 'invalid' }
      event = {
        type: 'question.requested',
        id,
        project: clip(path.basename(req.project), 60),
        question: req.question,
        options,
        voice: req.allow_voice !== false,
        seconds: 120,
      }
    }
    return new Promise((resolve) => {
      const cancel = () => finish({ status: 'canceled' })
      const timer = setTimeout(() => finish({ status: 'expired' }), event.seconds * 1000)
      const finish = (result) => {
        if (!this.pending.delete(id)) return
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        if (this.audio?.target === id) this.cancelAudio()
        if (hook) this.send?.({ type: 'request.resolved', id, decision: result.decision || 'mac' })
        else this.send?.({ type: 'question.resolved', id, status: result.status })
        resolve(result)
      }
      this.pending.set(id, { hook, event, finish })
      signal.addEventListener('abort', cancel, { once: true })
      this.send(event)
    })
  }
  receive(msg) {
    const { id, type } = msg
    if (type === 'pong') return
    if (type === 'history.request') {
      this.send(this.sessions.history(id, msg.before))
      if (!msg.before && this.interactive) this.sessions.sync(this.send, id)
    } else if (type === 'approval.respond') {
      const q = this.pending.get(id)
      if (q?.hook && ['allow', 'deny', 'mac'].includes(msg.decision))
        q.finish({ decision: msg.decision })
    } else if (type === 'question.respond') {
      if (this.sessions.visible.has(id)) {
        const send = this.send
        this.sessions
          .submit(msg)
          .catch(() => 'failed')
          .then((status) => {
            if (this.send !== send) return
            send({ type: 'question.resolved', id, status })
            if (['stale', 'failed'].includes(status))
              send({
                type: 'question.requested',
                id: 'error-' + id,
                project: 'Crankdex',
                question: this.text(
                  'Envio não confirmado. Confira no Codex.',
                  'Check the chat in Codex.',
                ),
                voice: false,
                options: [],
                seconds: 15,
              })
            this.refresh()
          })
        return
      }
      const q = this.pending.get(id)
      if (!q || q.hook) return
      if (msg.decision === 'mac') q.finish({ status: 'mac' })
      else if (validText(msg.text) && ['text', 'voice', 'choice', 'quick'].includes(msg.source))
        q.finish({ status: 'answered', answer: msg.text, source: msg.source })
    } else if (type === 'message.save') {
      const s = this.sessions.find(msg.target)
      if (s && validText(msg.text) && /^[a-f0-9]{24}$/.test(id)) {
        try {
          const folder = path.join(state, 'drafts')
          fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
          if (!fs.lstatSync(folder).isDirectory()) throw Error('draft')
          fs.writeFileSync(
            path.join(folder, id + '.txt'),
            s.project + ' • ' + s.id + '\n\n' + msg.text + '\n',
            { flag: 'wx', mode: 0o600 },
          )
          return this.send({ type: 'message.saved', id })
        } catch {}
      }
      this.send({ type: 'message.error', id })
    } else if (type.startsWith('voice.')) this.record(msg)
    else throw Error('message')
  }
  cancelAudio() {
    if (!this.audio) return
    this.audio.controller.abort()
    clearTimeout(this.audio.timer)
    this.audio.data.fill(0)
    this.audio = null
  }
  record(msg) {
    const { type, id, target } = msg
    const fail = (reason) => {
      this.cancelAudio()
      this.send({ type: 'voice.error', id, reason })
    }
    if (type === 'voice.start') {
      this.cancelAudio()
      const event = this.pending.get(target)?.event
      const session = this.sessions.find(this.sessions.visible.get(target)?.thread || target)
      const project = session?.project || (event?.voice && event.project)
      if (!this.voice || !project || !/^[a-f0-9]{8}$/.test(id))
        return fail(this.text('Voz indisponível', 'Voice unavailable'))
      const timer = setTimeout(
        () => fail(this.text('Gravação expirada', 'Recording expired')),
        70000,
      )
      this.audio = {
        id,
        target,
        project,
        timer,
        controller: new AbortController(),
        data: Buffer.alloc(1920000),
        size: 0,
      }
      return
    }
    const a = this.audio
    if (!a || a.id !== id) return
    if (type === 'voice.cancel') return this.cancelAudio()
    if (a.busy) return
    if (type === 'voice.chunk') {
      if (!Buffer.isBuffer(msg.pcm) || a.size + msg.pcm.length > a.data.length)
        return fail(this.text('Limite de áudio', 'Audio limit'))
      a.timer.refresh()
      a.size += msg.pcm.copy(a.data, a.size)
      msg.pcm.fill(0)
    } else if (type === 'voice.finish') {
      clearTimeout(a.timer)
      const pcm = a.data.subarray(0, a.size)
      if (!audible(pcm)) return fail(this.text('Não ouvi sua voz', 'No voice detected'))
      a.busy = true
      this.send({ type: 'voice.processing', id })
      transcribe(pcm, a.project, this.cfg.language, a.controller.signal)
        .then((text) => {
          if (this.audio === a) {
            this.send({ type: 'voice.result', id, text })
            this.cancelAudio()
          }
        })
        .catch(() => {
          if (this.audio === a) fail(this.text('Falha na transcrição', 'Transcription failed'))
        })
    }
  }
}
