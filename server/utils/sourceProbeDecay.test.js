/**
 * 回归：音源探测的连续失败判定必须带时间衰减，且
 *  1) 新的成功结果能打断历史的连续失败（不被永久染成 down）
 *  2) 超过 24h 的旧失败结果不再计入连续失败 / 陈旧格子降级为 unknown
 *  3) 仅连续的失败才计入 streak；中间成功即归零
 *  4) 自动关闭的 crossed 判定也基于衰减后的连续失败数
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { computeRecentFailStreak } from './sourceProbeStore.js'

const HOUR = 60 * 60 * 1000
const iso = (msAgo, now) => new Date(now - msAgo).toISOString()

test('空 outcomes → streak=0，非陈旧', () => {
  const r = computeRecentFailStreak([], Date.now())
  assert.equal(r.streak, 0)
  assert.equal(r.stale, false)
})

test('尾部连续 3 次失败（近期）→ streak=3', () => {
  const now = Date.now()
  const outcomes = [
    { ok: 1, at: iso(5 * HOUR, now) },
    { ok: 0, at: iso(3 * HOUR, now) },
    { ok: 0, at: iso(2 * HOUR, now) },
    { ok: 0, at: iso(1 * HOUR, now) },
  ]
  const r = computeRecentFailStreak(outcomes, now)
  assert.equal(r.streak, 3)
  assert.equal(r.stale, false)
})

test('中间一次成功会打断连续失败 → streak 从尾部重算', () => {
  const now = Date.now()
  const outcomes = [
    { ok: 0, at: iso(4 * HOUR, now) },
    { ok: 0, at: iso(3 * HOUR, now) },
    { ok: 1, at: iso(2 * HOUR, now) }, // 成功打断
    { ok: 0, at: iso(1 * HOUR, now) },
    { ok: 0, at: iso(0.5 * HOUR, now) },
  ]
  const r = computeRecentFailStreak(outcomes, now)
  assert.equal(r.streak, 2, '只数成功之后的 2 次失败，历史 2 次不算')
})

test('尾部是成功 → streak=0（历史失败全部作废）', () => {
  const now = Date.now()
  const outcomes = [
    { ok: 0, at: iso(200 * HOUR, now) }, // 极旧的 174+ 次失败场景
    { ok: 0, at: iso(150 * HOUR, now) },
    { ok: 1, at: iso(1 * HOUR, now) }, // 最新成功，打断一切
  ]
  const r = computeRecentFailStreak(outcomes, now)
  assert.equal(r.streak, 0)
})

test('超过 24h 的失败结果不计入，且标为陈旧', () => {
  const now = Date.now()
  const outcomes = [
    { ok: 0, at: iso(30 * HOUR, now) },
    { ok: 0, at: iso(28 * HOUR, now) },
    { ok: 0, at: iso(26 * HOUR, now) },
  ]
  const r = computeRecentFailStreak(outcomes, now)
  assert.equal(r.streak, 0, '全部超过 24h，不应计入连续失败')
  assert.equal(r.stale, true, '格子应被判为陈旧')
})

test('窗口内新旧混合：只累加 24h 内的连续失败', () => {
  const now = Date.now()
  const outcomes = [
    { ok: 0, at: iso(48 * HOUR, now) }, // 陈旧，不计
    { ok: 0, at: iso(25 * HOUR, now) }, // 陈旧，不计
    { ok: 0, at: iso(10 * HOUR, now) }, // 计入
    { ok: 0, at: iso(2 * HOUR, now) },  // 计入
  ]
  const r = computeRecentFailStreak(outcomes, now)
  assert.equal(r.streak, 2)
})

test('时间边界：恰好小于 24h 计入，超过不计入', () => {
  const now = Date.now()
  const within = computeRecentFailStreak([{ ok: 0, at: iso(23 * HOUR, now) }], now)
  const beyond = computeRecentFailStreak([{ ok: 0, at: iso(25 * HOUR, now) }], now)
  assert.equal(within.streak, 1)
  assert.equal(beyond.streak, 0)
})
