import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { hex, model, prepare, validText, executable } from './state.mjs'
import vocabulary from '../config/vocabulary.json' with { type: 'json' }

const checksum = '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b'
export async function verifyModel(file) {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  if (hash.digest('hex') !== checksum) throw Error('model')
}
export async function downloadModel() {
  prepare()
  if (fs.existsSync(model)) {
    try {
      await verifyModel(model)
      return
    } catch {}
  }
  const tmp = model + '.' + hex(8) + '.part'
  try {
    const response = await fetch(
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin',
      { signal: AbortSignal.timeout(600000) },
    )
    if (!response.ok) throw Error('download')
    let length = 0
    await pipeline(
      response.body,
      async function* (chunks) {
        for await (const chunk of chunks) {
          length += chunk.length
          if (length > 510_000_000) throw Error('size')
          yield chunk
        }
      },
      fs.createWriteStream(tmp, { mode: 0o600, flags: 'wx' }),
    )
    await verifyModel(tmp)
    fs.renameSync(tmp, model)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
export function audible(pcm) {
  let hits = 0
  for (let offset = 0; offset + 640 <= pcm.length; offset += 640) {
    let power = 0
    for (let i = offset; i < offset + 640; i += 2) power += pcm.readInt16LE(i) ** 2
    if (power > 320 * 120 * 120 && ++hits >= 6) return true
  }
  return false
}
function header(size) {
  const wav = Buffer.alloc(44)
  wav.write('RIFF')
  wav.writeUInt32LE(size + 36, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(16000, 24)
  wav.writeUInt32LE(32000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(size, 40)
  return wav
}
// whisper.cpp reads a WAV on stdin. Never create an audio or transcript file.
export function transcribe(
  pcm,
  project,
  language,
  signal,
  cli = executable('whisper-cli'),
  file = model,
) {
  return new Promise((resolve, reject) => {
    if (!cli || !audible(pcm) || pcm.length > 1920000) return reject(Error('voice'))
    const prompt = vocabulary.default + ' ' + (vocabulary[project.toLowerCase()] || '')
    const child = execFile(
      cli,
      [
        '-m',
        file,
        '-l',
        language,
        '-nt',
        '-np',
        '-ng',
        '-otxt',
        '-of',
        '-',
        '--prompt',
        prompt,
        '-f',
        '-',
      ],
      { signal, timeout: 45000, maxBuffer: 128 * 1024, windowsHide: true },
      (error, output) => {
        const text = output.trim()
        if (error || !validText(text)) reject(Error('transcribe'))
        else resolve(text)
      },
    )
    child.stdin.on('error', () => {})
    child.stdin.write(header(pcm.length))
    child.stdin.end(pcm)
  })
}
