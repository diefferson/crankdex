import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { randomBytes } from 'node:crypto'
export function cipher(key, prefix, count, client) {
  if (count >= 0x7fffffff) throw Error('counter')
  const nonce = Buffer.alloc(24)
  prefix.copy(nonce)
  nonce.writeUInt32BE(count + (client ? 0x80000000 : 0), 20)
  return xchacha20poly1305(key, nonce)
}
export function attach(socket, key, callbacks) {
  let prefix,
    ready = false,
    rx = 0,
    tx = 0,
    buffer = ''
  const timeout = setTimeout(() => socket.destroy(), 8000)
  socket.setNoDelay(true)
  socket.on('error', () => socket.destroy())
  socket.on('close', () => {
    clearTimeout(timeout)
    if (ready) callbacks.close()
  })
  function send(value) {
    if (socket.destroyed) return
    const data = Buffer.from(JSON.stringify(value))
    if (data.length > 16384 || socket.writableLength > 524288 || tx >= 0x7fffffff)
      return socket.destroy()
    const encrypted = cipher(key, prefix, tx++, false).encrypt(data)
    socket.write(Buffer.from(encrypted).toString('hex') + '\n')
  }
  function line(raw) {
    if (!prefix) {
      if (!/^[0-9a-f]{8}$/.test(raw)) throw Error('hello')
      const challenge = randomBytes(16)
      prefix = Buffer.concat([challenge, Buffer.from(raw, 'hex')])
      socket.write('CD2 ' + challenge.toString('hex') + '\n')
      return send({ type: 'hello' })
    }
    if (raw.length > 32800 || raw.length % 2 || !/^[0-9a-f]+$/.test(raw)) throw Error('frame')
    const data = Buffer.from(cipher(key, prefix, rx++, true).decrypt(Buffer.from(raw, 'hex')))
    if (ready && data[0] === 86 && data.length > 9 && data.length % 2)
      return callbacks.receive({
        type: 'voice.chunk',
        id: data.toString('ascii', 1, 9),
        pcm: data.subarray(9),
      })
    const msg = JSON.parse(data.toString())
    if (!ready) {
      if (msg.type !== 'auth') throw Error('auth')
      clearTimeout(timeout)
      ready = true
      callbacks.open(send, msg.interactive === true, msg.app_version, msg.app_build, msg.pinned_tabs === true)
    } else callbacks.receive(msg)
  }
  socket.on('data', (bytes) => {
    try {
      buffer += bytes.toString('latin1')
      let end
      while ((end = buffer.indexOf('\n')) !== -1) {
        line(buffer.slice(0, end))
        buffer = buffer.slice(end + 1)
      }
      if (buffer.length > 32800) throw Error('overflow')
    } catch {
      socket.destroy()
    }
  })
}
