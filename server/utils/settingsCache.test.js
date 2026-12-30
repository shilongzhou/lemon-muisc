/**
 * 回归：getMergedSettings 的短 TTL 缓存必须
 *  1) 在 TTL 内复用结果（消除搜索链路里每个音源×平台的全表 SELECT）
 *  2) setGlobalSettings / setUserSettings 写入后立即失效（不能读到旧值）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { initDB, getDB } from '../db.js'
import {
  getGlobalSettings,
  getUserSettings,
  getMergedSettings,
  setGlobalSettings,
  setUserSettings,
  invalidateSettingsCache,
  isGlobalSettingKey,
} from './userSettings.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-cache-'))
initDB(tmp)
const UID = 'cache_test_user'
getDB().prepare(
  'INSERT OR IGNORE INTO users (id, username, password_hash) VALUES (?, ?, ?)',
).run(UID, 'cache_tester', 'x')

test('TTL 内重复读取返回相同快照，不重复查库', () => {
  setGlobalSettings({ 'download.maxDownloadNum': '3' })
  setUserSettings(UID, { 'source.enabledPlatforms': '{"a":["tx"]}' })

  // 先读一次填充缓存（set 刚清过缓存）
  assert.equal(getGlobalSettings()['download.maxDownloadNum'], '3')
  // 直接改库（绕过写入函数）模拟外部变更：TTL 内应仍命中旧缓存
  getDB().prepare('UPDATE settings SET value = ? WHERE key = ?').run('9', 'download.maxDownloadNum')
  const first = getGlobalSettings()
  assert.equal(first['download.maxDownloadNum'], '3')
  const second = getGlobalSettings()
  assert.equal(second['download.maxDownloadNum'], '3')
})

test('setGlobalSettings 写入后缓存立即失效', () => {
  setGlobalSettings({ 'download.maxDownloadNum': '5' })
  const merged = getMergedSettings(UID)
  assert.equal(merged['download.maxDownloadNum'], '5')
  assert.equal(merged['source.enabledPlatforms'], '{"a":["tx"]}')
})

test('setUserSettings 写入后对应用户缓存立即失效', () => {
  setUserSettings(UID, { 'source.enabledPlatforms': '{"a":["wy","kg"]}' })
  assert.equal(getUserSettings(UID)['source.enabledPlatforms'], '{"a":["wy","kg"]}')
  assert.equal(getMergedSettings(UID)['source.enabledPlatforms'], '{"a":["wy","kg"]}')
})

test('返回对象为副本，调用方修改不会污染缓存', () => {
  const a = getGlobalSettings()
  a['download.maxDownloadNum'] = 'HACKED'
  const b = getGlobalSettings()
  assert.notEqual(b['download.maxDownloadNum'], 'HACKED')
})

test('invalidateSettingsCache 清空后重新读取拿到库里最新值', () => {
  getDB().prepare('UPDATE settings SET value = ? WHERE key = ?').run('7', 'download.maxDownloadNum')
  assert.equal(getGlobalSettings()['download.maxDownloadNum'], '5', '失效前仍是缓存值')
  invalidateSettingsCache()
  assert.equal(getGlobalSettings()['download.maxDownloadNum'], '7', '失效后拿到新值')
})

/** 回归：下载多歌手归属键必须在白名单内，否则 PUT /settings 会丢弃该设置 */
test('download.artistGroupMode 是可保存的全局设置键', () => {
  assert.equal(isGlobalSettingKey('download.artistGroupMode'), true)
  // 端到端：写入 -> 读回，确认不会被白名单拦截
  setGlobalSettings({ 'download.artistGroupMode': 'primary' })
  invalidateSettingsCache()
  assert.equal(getGlobalSettings()['download.artistGroupMode'], 'primary')
})

test.after(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
})
