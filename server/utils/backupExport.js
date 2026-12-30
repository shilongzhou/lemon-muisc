import { getDB } from '../db.js'

function stampDate() {
  return new Date().toISOString().slice(0, 10)
}

/** 音源脚本导出（全局 user_apis），格式与备份导入的 data.sources 兼容 */
export function buildSourcesExportPayload() {
  const rows = getDB().prepare(`
    SELECT id, name, description, author, version, homepage, script, sources
    FROM user_apis ORDER BY created_at ASC
  `).all()
  const sources = rows
    .filter((r) => String(r.script || '').trim())
    .map((r) => {
      let parsed = {}
      try {
        parsed = JSON.parse(r.sources || '{}') || {}
      } catch {
        parsed = {}
      }
      return {
        id: r.id,
        name: r.name || '',
        description: r.description || '',
        author: r.author || '',
        version: r.version || '',
        homepage: r.homepage || '',
        script: r.script,
        sources: parsed,
      }
    })
  return {
    filename: `lemon-sources-${stampDate()}.json`,
    payload: {
      app: 'lemon-music',
      type: 'sources-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: { sources },
    },
  }
}
