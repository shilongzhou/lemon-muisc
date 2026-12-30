import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { readFlacMetaFromHead } from './meta.js'

function buildFlacHeader({ sampleRate = 48000, totalSamples = 48000 * 200, title = '测试曲', artist = '测试歌手', withVorbis = true } = {}) {
  const chunks = [Buffer.from('fLaC')]
  // STREAMINFO block (34 bytes)
  const si = Buffer.alloc(34)
  si[10] = (sampleRate >> 12) & 0xff
  si[11] = (sampleRate >> 4) & 0xff
  si[12] = (sampleRate & 0x0f) << 4
  const low = totalSamples >>> 0
  si[13] = (totalSamples / 4294967296) & 0x0f
  si[14] = (low >>> 24) & 0xff
  si[15] = (low >>> 16) & 0xff
  si[16] = (low >>> 8) & 0xff
  si[17] = low & 0xff
  const siHeader = Buffer.from([0x00, 0x00, 0x00, 0x22]) // type 0, len 34
  chunks.push(siHeader, si)
  if (withVorbis) {
    const vendor = Buffer.from('test')
    const comments = [`TITLE=${title}`, `ARTIST=${artist}`].map((s) => {
      const b = Buffer.from(s, 'utf8')
      const len = Buffer.alloc(4); len.writeUInt32LE(b.length)
      return Buffer.concat([len, b])
    })
    const body = Buffer.concat([
      (() => { const b = Buffer.alloc(4); b.writeUInt32LE(vendor.length); return b })(),
      vendor,
      (() => { const b = Buffer.alloc(4); b.writeUInt32LE(comments.length); return b })(),
      ...comments,
    ])
    const vHeader = Buffer.from([0x84, (body.length >> 16) & 0xff, (body.length >> 8) & 0xff, body.length & 0xff]) // last block, type 4
    chunks.push(vHeader, body)
  } else {
    // 仅一个空的 last block 收尾
    chunks.push(Buffer.from([0x81, 0x00, 0x00, 0x00]))
  }
  // 填充一些"音频数据"，验证只读头不受影响
  chunks.push(Buffer.alloc(4096, 0xab))
  return Buffer.concat(chunks)
}

function tmpFlac(buf) {
  const p = path.join(os.tmpdir(), `fasthead-${Date.now()}-${Math.random().toString(36).slice(2)}.flac`)
  fs.writeFileSync(p, buf)
  return p
}

test('FLAC 头解析：标签与时长正确', () => {
  const p = tmpFlac(buildFlacHeader())
  try {
    const m = readFlacMetaFromHead(p)
    assert.ok(m, '应返回 meta')
    assert.equal(m.title, '测试曲')
    assert.equal(m.artist, '测试歌手')
    assert.equal(m.duration, 200)
    assert.equal(m.format, 'FLAC')
  } finally { fs.unlinkSync(p) }
})

test('FLAC 头解析：无 VORBIS 块仍能得到时长', () => {
  const p = tmpFlac(buildFlacHeader({ withVorbis: false }))
  try {
    const m = readFlacMetaFromHead(p)
    assert.ok(m)
    assert.equal(m.duration, 200)
    assert.equal(m.title, '')
  } finally { fs.unlinkSync(p) }
})

test('FLAC 头解析：非 FLAC 文件返回 null', () => {
  const p = tmpFlac(Buffer.from('not a flac file at all, with enough bytes to be safe 1234567890'))
  try {
    assert.equal(readFlacMetaFromHead(p), null)
  } finally { fs.unlinkSync(p) }
})

test('FLAC 头解析：24bit 采样率边界(如 44100)正确', () => {
  const p = tmpFlac(buildFlacHeader({ sampleRate: 44100, totalSamples: 44100 * 180 }))
  try {
    const m = readFlacMetaFromHead(p)
    assert.ok(m)
    assert.equal(m.duration, 180)
  } finally { fs.unlinkSync(p) }
})
