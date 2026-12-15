import fs from 'node:fs'
import path from 'node:path'
import { zipSync, unzipSync, strFromU8 } from 'fflate'
import { digest, version } from '../bridge/state.mjs'
const out = 'dist/portable'
fs.mkdirSync(out, { recursive: true })
const plugin = 'plugins/crankdex'
const contents = {}
for (const file of [
  '.agents/plugins/marketplace.json',
  'README.md',
  'PRIVACY.md',
  'LICENSE',
  'docs/GALLERY.md',
  'docs/RELEASE.md',
  'docs/index.html',
  'protocol/specification.md',
  ...['home', 'sessions', 'pinned', 'chat', 'question', 'menu', 'voice', 'upload', 'review', 'approval', 'done', 'error']
    .map((screen) => 'docs/mockups/' + screen + '.png'),
  ...[
    'bin/crankdex.cjs',
    'bin/THIRD-PARTY.txt',
    'mcp.json',
    'plugin.json',
    'hooks/hooks.json',
    'skills/crankdex-setup/SKILL.md',
    'skills/crankdex-interaction/SKILL.md',
    'skills/crankdex-troubleshooting/SKILL.md',
  ].map((name) => plugin + '/' + name),
]) {
  const data = fs.readFileSync(file)
  if (
    data.includes(Buffer.from(process.cwd())) ||
    /CD2 [\d.]+ (pt|en) [a-f0-9]{64}/.test(data.toString())
  )
    throw Error(file)
  contents['Crankdex/' + file] = new Uint8Array(data)
}
const name = 'Crankdex-Plugin.zip'
const archive = zipSync(contents, { level: 9 })
fs.writeFileSync(path.join(out, name), archive)
const recovered = unzipSync(archive)
for (const [file, bytes] of Object.entries(contents))
  if (digest(recovered[file]) !== digest(bytes)) throw Error(file)
const files = [name]
let licenses = fs.readFileSync(plugin + '/bin/THIRD-PARTY.txt', 'utf8')
if (fs.existsSync(out + '/Crankdex.zip')) {
  const pdx = unzipSync(fs.readFileSync(out + '/Crankdex.zip'))
  const list = [
    'main.pdz',
    'pdxinfo',
    'pdex.bin',
    'Roobert-11-Medium.pft',
    'system/card.pdi',
    'system/icon.pdi',
    'system/launchImage.pdi',
  ]
  if (
    list.some((file) => !pdx['Crankdex.pdx/' + file]) ||
    Object.keys(pdx).length !== list.length ||
    !strFromU8(pdx['Crankdex.pdx/pdxinfo']).includes('version=' + version + '\n')
  )
    throw Error('Rebuild Playdate ZIP')
  files.unshift('Crankdex.zip')
  licenses += '\nMonocypher\n' + fs.readFileSync(out + '/Monocypher.txt', 'utf8')
}
fs.writeFileSync(out + '/THIRD-PARTY.txt', licenses)
files.push('THIRD-PARTY.txt')
fs.writeFileSync(
  out + '/SHA256SUMS',
  files.map((f) => digest(fs.readFileSync(out + '/' + f)) + '  ' + f + '\n').join(''),
)
console.log(version, files)
