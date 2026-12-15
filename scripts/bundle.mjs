import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
const bin = 'plugins/crankdex/bin'
const result = await build({
  entryPoints: ['bridge/index.mjs'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: bin + '/crankdex.cjs',
  metafile: true,
  loader: { '.html': 'text' },
})
const included = new Set()
for (const file of Object.keys(result.metafile.inputs)) {
  const parts = file.split('/')
  const idx = parts.lastIndexOf('node_modules')
  if (idx !== -1)
    included.add(parts.slice(0, idx + (parts[idx + 1].startsWith('@') ? 3 : 2)).join('/'))
}
let licenses = fs.readFileSync('LICENSE', 'utf8')
for (const folder of [...included].sort()) {
  const pkg = JSON.parse(fs.readFileSync(path.join(folder, 'package.json')))
  const files = fs
    .readdirSync(folder)
    .filter((name) => /^(li[cs]en[cs]e|notice|copying)([.-]|$)/i.test(name))
  if (!files.length) throw Error('Missing license for ' + folder)
  licenses += '\n\n' + pkg.name + ' ' + pkg.version + '\n'
  for (const file of files) licenses += fs.readFileSync(path.join(folder, file), 'utf8')
}
fs.writeFileSync(bin + '/THIRD-PARTY.txt', licenses)
console.log('Portable MCP bundle with ' + included.size + ' dependency notices')
