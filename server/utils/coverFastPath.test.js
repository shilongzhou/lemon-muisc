import test from 'node:test'
import assert from 'node:assert/strict'
import { extractFlacPicture } from '../meta.js'

// JPEG magic，用于让 detectImageMime 识别为 image/jpeg
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
  Buffer.alloc(200, 0xaa),
])

function flacBlock(type, payload, last = false) {
  const head = Buffer.alloc(4)
  head[0] = (last ? 0x80 : 0) | type
  head[1] = (payload.length >> 16) & 0xff
  head[2] = (payload.length >> 8) & 0xff
  head[3] = payload.length & 0xff
  return Buffer.concat([head, payload])
}

function streamInfoBlock() {
  return flacBlock(0, Buffer.alloc(34))
}

/** 构造一个 PICTURE 块的 payload（type=3 前置封面 + JPEG） */
function picturePayload(mime = 'image/jpeg', img = jpeg) {
  const mimeBuf = Buffer.from(mime)
  const descBuf = Buffer.alloc(0)
  const u32 = (n) => {
    const b = Buffer.alloc(4)
    b.writeUInt32BE(n, 0)
    return b
  }
  // type(4) + mimeLen(4)+mime + descLen(4)+desc + width,height,depth,colors(16) + picLen(4)+pic
  return Buffer.concat([
    u32(3),
    u32(mimeBuf.length), mimeBuf,
    u32(descBuf.length), descBuf,
    Buffer.alloc(16),
    u32(img.length), img,
  ])
}

function makeFlacHead({ picture = true, mime = 'image/jpeg' } = {}) {
  const parts = [Buffer.from('fLaC'), streamInfoBlock()]
  if (picture) parts.push(flacBlock(6, picturePayload(mime)))
  parts.push(flacBlock(1, Buffer.alloc(16), true)) // PADDING last
  return Buffer.concat(parts)
}

test('FLAC 快路径：从头部提取内嵌封面', () => {
  const head = makeFlacHead()
  const got = extractFlacPicture(head)
  assert.ok(got, '应提取到封面')
  assert.equal(got.mime, 'image/jpeg')
  assert.ok(got.buffer.length > 0)
  assert.equal(got.buffer.length, jpeg.length)
})

test('FLAC 快路径：无 PICTURE 块返回 null', () => {
  const head = makeFlacHead({ picture: false })
  assert.equal(extractFlacPicture(head), null)
})

test('FLAC 快路径：截断/损坏 buffer 不抛错，返回 null', () => {
  assert.doesNotThrow(() => {
    assert.equal(extractFlacPicture(Buffer.from([0x66, 0x4c, 0x61, 0x43])), null)
    assert.equal(extractFlacPicture(Buffer.alloc(0)), null)
    assert.equal(extractFlacPicture(null), null)
  })
})

test('FLAC 快路径：封面 MIME 非 jpeg 时按图片内容识别', () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(100, 0xbb),
  ])
  const head = makeFlacHead()
  // 用 PNG 图片内容但声明 jpeg -> 应以实际 magic 为准
  const payload = picturePayload('image/jpeg', png)
  const parts = [Buffer.from('fLaC'), streamInfoBlock(), flacBlock(6, payload), flacBlock(1, Buffer.alloc(16), true)]
  const got = extractFlacPicture(Buffer.concat(parts))
  assert.ok(got)
  assert.equal(got.mime, 'image/png')
})
