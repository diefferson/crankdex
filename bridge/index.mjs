import page from './setup.html'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { hex, load, prepare, version } from './state.mjs'
import { supported } from './core.mjs'
import { detach, query, serve, start } from './service.mjs'
import { wizard } from './setup.mjs'

const controls = {
  playdate_setup: 'Open local browser setup and choose project roots.',
  playdate_pair: 'Open USB provisioning. A user must select the device and confirm.',
  playdate_configure: 'Open local project, language, voice and startup settings.',
  playdate_disconnect: 'Open service controls. The user can pause without deleting data.',
  playdate_unpair: 'Open revocation controls. User confirmation required.',
  playdate_uninstall: 'Open removal controls. Retains drafts and requires user confirmation.',
}
const project = { type: 'string', description: 'Absolute root of this selected workspace' }
function tool(name, description, properties = {}, required = []) {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
  }
}
const tools = [
  ...Object.entries(controls).map(([name, description]) => tool(name, description)),
  tool('playdate_status', 'Check availability before asking a question.'),
  tool(
    'playdate_diagnostics',
    'Report the connected Playdate app version and build, bridge and MCP versions, and health without paths or chat text.',
  ),
  tool(
    'playdate_notify',
    'Send a short informational alert without requesting a decision.',
    { project, message: { type: 'string', maxLength: 160 } },
    ['project', 'message'],
  ),
  tool(
    'ask_playdate',
    'One clarification, never approvals or secrets. On pending, repeat with the continuation. Return to chat after 120 seconds.',
    {
      project,
      question: { type: 'string', maxLength: 1000 },
      options: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 200 } },
      allow_voice: { type: 'boolean' },
      continuation: { type: 'string' },
    },
    ['project', 'question'],
  ),
]
class Inbox {
  pending = new Map()
  async ask(args, signal) {
    let token = args.continuation,
      entry = this.pending.get(token)
    if (signal.aborted) return { status: 'canceled' }
    if (!token) {
      if (this.pending.size >= 5) return { status: 'busy' }
      token = hex()
      const ctl = new AbortController()
      entry = {
        project: args.project,
        question: args.question,
        ctl,
        result: query({ ...args, tool: 'ask_playdate' }, ctl.signal),
        timer: setTimeout(() => this.drop(token), 130000).unref(),
      }
      this.pending.set(token, entry)
    }
    if (!entry || entry.project !== args.project || entry.question !== args.question)
      return { status: 'expired' }
    if (entry.reading) return { status: 'busy' }
    entry.reading = true
    const cancel = () => this.drop(token)
    signal.addEventListener('abort', cancel, { once: true })
    let timer
    try {
      const result = await Promise.race([
        entry.result,
        new Promise((resolve) => {
          timer = setTimeout(
            () =>
              resolve({
                status: 'pending',
                continuation: token,
                next: 'Call again with the same question, project and continuation.',
              }),
            45000,
          )
        }),
      ])
      if (result.status !== 'pending') this.drop(token)
      return result
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      entry.reading = false
    }
  }
  drop(token) {
    const entry = this.pending.get(token)
    if (entry) {
      clearTimeout(entry.timer)
      entry.ctl.abort()
      this.pending.delete(token)
    }
  }
}
async function mcp() {
  const server = new Server(
    { name: 'crankdex', version },
    {
      capabilities: { tools: {} },
      instructions:
        'Only share the current selected project. Ask in chat unless answered. Never request secrets or authorize actions through these tools.',
    },
  )
  const inbox = new Inbox()
  const startup = load()?.auto ? start().catch(() => {}) : Promise.resolve()
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const { name, arguments: args = {} } = params
    let result
    if (Object.hasOwn(controls, name)) {
      prepare()
      detach('setup', name)
      result = { status: 'setup_requested', requires_local_confirmation: true }
    } else {
      await startup
      if (name === 'playdate_status' || name === 'playdate_diagnostics') {
        result = await query({ tool: 'status' }, signal)
        if (name === 'playdate_diagnostics')
          result = {
            ...result,
            configured: !!load()?.key,
            plugin_version: version,
            service_running: !!result.version,
          }
      } else if (name === 'playdate_notify') result = await query({ ...args, tool: name }, signal)
      else if (name === 'ask_playdate') result = await inbox.ask(args, signal)
      else throw Error('Unknown tool')
    }
    return { content: [{ type: 'text', text: JSON.stringify(result) }] }
  })
  server.onclose = () => {
    for (const token of inbox.pending.keys()) inbox.drop(token)
  }
  await server.connect(new StdioServerTransport())
}
async function hook() {
  let raw = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    raw += chunk
    if (raw.length > 65536) return
  }
  const h = JSON.parse(raw)
  if (!supported(h) || !load()?.approvals) return
  const { decision } = await query({ tool: 'hook', h })
  if (decision === 'allow' || decision === 'deny')
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PermissionRequest',
          decision: { behavior: decision },
        },
      }),
    )
}
async function main() {
  switch (process.argv[2]) {
    case 'mcp':
      return mcp()
    case 'serve':
      return serve()
    case 'hook':
      return hook().catch(() => {})
    case 'status':
      return console.log(JSON.stringify(await query({ tool: 'status' })))
    case 'start':
      return console.log(JSON.stringify(await start()))
    case 'setup': {
      const { url } = await wizard(process.argv[3], !process.argv.includes('--manual'), page)
      if (process.stdout.isTTY || process.argv.includes('--manual')) console.log(url)
      return
    }
    default:
      throw Error('usage')
  }
}
main().catch((e) => {
  console.error('Crankdex:', e.code || 'Check settings, paths and local permissions')
  process.exitCode = 1
})
