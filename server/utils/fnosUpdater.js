/**
 * 飞牛 fnOS 应用内升级。
 *
 * 与 appcenter-cli 不同，应用中心守护进程提供就地升级通道：
 * 暂存安装包 → 升级前检查 → 提交升级任务，由守护进程完成
 * 停止旧进程、替换文件、恢复运行状态，用户无需到应用中心手动导入。
 *
 * 通道为 Unix Socket + JSON RPC，仅在 fnOS 上存在；其他平台回落到
 * 「保存安装包 + 手动安装」的旧流程。
 *
 * RPC 路径对齐 trim-cli 的 /app-center/v1/*（本通道为 /rpc/v1/*）。
 * immediateStart 对应 CLI 的 --no-start：控制「升级完成后是否自动启用应用」，
 * 并不表示「是否创建升级任务」。应用内升级应传 true，否则升完可能停在停用态。
 */
import fs from 'fs'
import http from 'http'
import crypto from 'crypto'
import os from 'os'
import path from 'path'

/** 应用中心守护进程 socket */
const DAEMON_SOCKET = '/var/run/com.trim.app.center.sock'
const APP_NAME = 'lemon-music'
const MAX_RESPONSE_BYTES = 1024 * 1024
const RPC_TIMEOUT_MS = 30000
const DOWNLOAD_TIMEOUT_MS = 180000
const STATUS_RETRY_MS = 1500
const UPDATE_WAIT_MS = 180000
const PREREQ_WAIT_MS = 300000

/** 本次进程实例标识：用于判断应用是否真的重启过 */
const BOOT_ID = crypto.randomUUID()

export function getBootId() {
  return BOOT_ID
}

/** 当前主机对应的 FPK 架构标识 */
export function detectHostArch() {
  const arch = os.arch()
  if (arch === 'x64') return 'x86'
  if (arch === 'arm64' || arch === 'arm') return 'arm'
  return 'other'
}

function resolveDaemonSocket() {
  try {
    if (fs.existsSync(DAEMON_SOCKET)) return DAEMON_SOCKET
    // 兼容个别版本的文件名差异
    const dir = path.dirname(DAEMON_SOCKET)
    const match = fs.readdirSync(dir).find((name) => /^com\.trim\.app.*\.sock$/.test(name))
    if (match) return path.join(dir, match)
  } catch {}
  return ''
}

/** 是否运行在飞牛 fnOS 且具备应用内升级通道 */
export function isFnOSHost() {
  return process.platform === 'linux' && Boolean(resolveDaemonSocket())
}

/**
 * 应用内静默升级开关。
 * 定制版默认关闭；设置 1/true/on/yes 才开启。
 */
export function isInAppUpdateAllowed() {
  const raw = String(process.env.LEMON_ALLOW_INAPP_UPDATE || '').trim().toLowerCase()
  // 定制版默认关闭：避免被上游签名包自动覆盖；设置 1 可显式开启
  if (!raw) return false
  return !['0', 'false', 'off', 'no'].includes(raw)
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 调用应用中心守护进程 RPC，返回信封里的 data */
function rpcCall(route, body, timeoutMs = RPC_TIMEOUT_MS) {
  const socketPath = resolveDaemonSocket()
  if (!socketPath) return Promise.reject(new Error('未检测到飞牛应用中心服务'))
  const payload = Buffer.from(JSON.stringify(body || {}))
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (err, data) => {
      if (settled) return
      settled = true
      if (err) reject(err)
      else resolve(data)
    }
    const req = http.request(
      {
        socketPath,
        path: route,
        method: 'POST',
        timeout: timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': payload.length,
        },
      },
      (res) => {
        const chunks = []
        let size = 0
        res.on('data', (chunk) => {
          size += chunk.length
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy()
            finish(new Error('应用中心响应异常'))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          if (res.statusCode !== 200) {
            finish(new Error(`应用中心返回 HTTP ${res.statusCode}`))
            return
          }
          let envelope
          try {
            envelope = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          } catch {
            finish(new Error('应用中心响应解析失败'))
            return
          }
          if (typeof envelope?.code !== 'number') {
            finish(new Error('应用中心响应格式异常'))
            return
          }
          if (envelope.code !== 0) {
            const code = envelope.code
            let msg = String(envelope.msg || `应用中心返回错误码 ${code}`).trim()
            // 10030：升级任务/向导参数被拒；签名与包名登记通过后通常可静默升级
            if (code === 10030 && !/手动安装/.test(msg)) {
              msg = `${msg}。若持续失败，请到应用中心手动安装本次 FPK`
            }
            const err = new Error(msg)
            err.daemonCode = code
            finish(err)
            return
          }
          finish(null, envelope.data || {})
        })
        res.on('error', (err) => finish(err))
      },
    )
    req.on('timeout', () => {
      req.destroy()
      finish(new Error('应用中心响应超时'))
    })
    req.on('error', (err) => finish(err))
    req.write(payload)
    req.end()
  })
}

/** 暂存安装包（守护进程复制到自己的目录），返回暂存结果 */
async function stagePackage(fpkPath) {
  const task = await rpcCall('/rpc/v1/download/task', {
    packageSourceType: 'file',
    path: fpkPath,
    language: 'zh-CN',
  })
  const taskId = String(task?.downloadTaskId || task?.taskId || '')
  if (!taskId) throw new Error('应用中心未返回暂存任务 ID')

  const deadline = Date.now() + DOWNLOAD_TIMEOUT_MS
  while (Date.now() < deadline) {
    const status = await rpcCall('/rpc/v1/download/status', {
      downloadTaskId: taskId,
      language: 'zh-CN',
    })
    const phase = status?.status
    if (phase === 2) {
      if (!status?.appName || !status?.version) {
        throw new Error('应用中心未能识别安装包内容')
      }
      return status
    }
    if (phase !== 1) {
      throw new Error(status?.message || `安装包暂存失败（状态 ${phase}）`)
    }
    await delay(STATUS_RETRY_MS)
  }
  throw new Error('安装包暂存超时')
}

async function getUpdateInfo({ version, packageType }) {
  return rpcCall('/rpc/v1/update/info', {
    appName: APP_NAME,
    updateVersion: version,
    packageType,
    language: 'zh-CN',
  })
}

function pickTaskMessage(status) {
  if (!status || typeof status !== 'object') return ''
  return String(
    status.message
    || status.outputText
    || status.progressText
    || status.msg
    || status.step
    || '',
  ).trim()
}

function pickTaskPhase(status) {
  if (!status || typeof status !== 'object') return null
  if (status.status != null) return status.status
  if (status.state != null) return status.state
  if (status.phase != null) return status.phase
  if (status.taskStatus != null) return status.taskStatus
  return null
}

function isTaskSuccess(phase, status) {
  if (status?.success === true || status?.finished === true) return true
  // FnDepot：status===2 且 progress>=100 视为成功
  if (phase === 2 || phase === '2') return true
  const s = String(phase || '').toLowerCase()
  return ['success', 'succeeded', 'done', 'completed', 'finish', 'finished', 'ok'].includes(s)
}

function isTaskFailed(phase, status) {
  if (status?.failed === true || status?.success === false) return true
  // FnDepot：3/4/5 = 失败 / 终止
  if (phase === 3 || phase === 4 || phase === 5 || phase === '3' || phase === '4' || phase === '5') return true
  if (typeof phase === 'number' && phase !== 0 && phase !== 1 && phase !== 2) return true
  const s = String(phase || '').toLowerCase()
  return ['fail', 'failed', 'error', 'canceled', 'cancelled', 'timeout'].includes(s)
}

function isTaskRunning(phase) {
  if (phase === 0 || phase === 1 || phase === '0' || phase === '1') return true
  const s = String(phase || '').toLowerCase()
  return !s || ['running', 'pending', 'processing', 'progress', 'wait', 'waiting', 'queued', 'active'].includes(s)
}

async function queryTaskStatus(taskId) {
  const id = String(taskId || '').trim()
  if (!id) return null
  // 对齐 FnDepot：POST { taskId, language }
  const bodies = [
    { taskId: id, language: 'zh-CN' },
    { taskId: id },
    { taskID: id, language: 'zh-CN' },
    { id, language: 'zh-CN' },
  ]
  const routes = [
    '/rpc/v1/update/status',
    '/rpc/v1/common/task-status',
    '/rpc/v1/install/status',
  ]
  let lastErr = null
  for (const route of routes) {
    for (const body of bodies) {
      try {
        return await rpcCall(route, body, 8000)
      } catch (e) {
        lastErr = e
      }
    }
  }
  if (lastErr) throw lastErr
  return null
}

/**
 * 轮询任务直至成功/失败/超时。
 * 升级成功时守护进程通常会先停掉本进程，循环自然中断；若一直活着直到超时，视为未真正执行。
 */
async function waitForDaemonTask(taskId, { onStep, timeoutMs, label }) {
  const deadline = Date.now() + timeoutMs
  let lastMsg = ''
  let sawRunning = false
  while (Date.now() < deadline) {
    let status = null
    try {
      status = await queryTaskStatus(taskId)
    } catch {
      // 升级杀进程前后 socket 可能短暂不可用；继续等
      await delay(STATUS_RETRY_MS)
      continue
    }
    if (!status) {
      await delay(STATUS_RETRY_MS)
      continue
    }
    const phase = pickTaskPhase(status)
    const msg = pickTaskMessage(status)
    if (msg && msg !== lastMsg) {
      lastMsg = msg
      try { onStep?.(msg) } catch {}
    }
    if (isTaskSuccess(phase, status)) return status
    if (isTaskFailed(phase, status)) {
      throw new Error(msg || `${label}失败（状态 ${phase}）`)
    }
    if (isTaskRunning(phase)) sawRunning = true
    await delay(STATUS_RETRY_MS)
  }
  throw new Error(
    sawRunning
      ? `${label}超时未完成（taskId=${taskId}）。请到飞牛应用中心查看任务，或手动安装 FPK。`
      : `${label}已提交但未见执行（taskId=${taskId}）。请到应用中心取消残留任务后重试，或手动安装 FPK。`,
  )
}

async function resolveUpdateInfo({ version, packageType, onStep }) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const info = await getUpdateInfo({ version, packageType })
    const volume = Number(info?.wizardInfo?.installedVolumeID || info?.wizardInfo?.installVolumeID)
    if (Number.isInteger(volume) && volume > 0) return info

    // trim-cli：info 有时先返回依赖任务，而不是 wizardInfo
    const prereqId = String(info?.taskId || info?.prerequisiteTaskId || info?.installTaskId || '').trim()
    if (prereqId) {
      try { onStep?.('正在处理升级依赖…') } catch {}
      await waitForDaemonTask(prereqId, {
        onStep,
        timeoutMs: PREREQ_WAIT_MS,
        label: '升级依赖任务',
      })
      continue
    }

    // 有向导但拿不到可复用参数时，才要求改手动安装（此前误把「已有参数」当成失败）
    if (info?.hasWizard && (!Array.isArray(info?.customParameters) || info.customParameters.length === 0)) {
      throw new Error('该版本需要在飞牛应用中心确认升级向导参数，请改用手动安装 FPK')
    }
    if (info?.hasLicense) {
      // 我们会传 agreedToProtocol；若仍无卷信息则走下一轮/报错
    }
  }
  throw new Error('无法确定应用安装卷，已中止升级')
}

async function submitUpdateTask({ version, packageType, installVolumeID, dataVolumeId, apiScope, customParameters }) {
  // 字段对齐 FnDepot 客户端（拆包自 fndepot.v0.4.6）：
  // agreedToProtocol + immediateStart + apiScope:{} + dataVolumeId
  const systemParameters = {
    agreedToProtocol: true,
    installVolumeID,
    dataVolumeId,
    immediateStart: true,
    apiScope: (apiScope && typeof apiScope === 'object') ? apiScope : {},
  }

  const task = await rpcCall('/rpc/v1/update/task', {
    appName: APP_NAME,
    updateVersion: version,
    packageType,
    systemParameters,
    customParameters: Array.isArray(customParameters) ? customParameters : [],
    language: 'zh-CN',
  })
  const taskId = String(task?.taskId || task?.updateTaskId || '')
  if (!taskId) throw new Error('应用中心未返回升级任务 ID')
  return taskId
}

function getStateDir() {
  const base = String(
    process.env.TRIM_PKGVAR
    || process.env.PKGVAR_PATH
    || process.env.CONFIG_PATH
    || path.join(process.cwd(), 'data'),
  ).trim()
  return path.join(base, 'update')
}

function getStateFile() {
  return path.join(getStateDir(), 'last-install.json')
}

/** 读取最近一次应用内升级的状态；重启后用于确认升级结果 */
export function readLastUpdateState() {
  try {
    const raw = fs.readFileSync(getStateFile(), 'utf8')
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object') return null
    return data
  } catch {
    return null
  }
}

export function writeLastUpdateState(state) {
  try {
    const dir = getStateDir()
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(getStateDir(), 'last-install.json')
    const tmp = `${file}.tmp`
    const payload = { ...state, bootId: BOOT_ID, updatedAt: Date.now() }
    fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    fs.renameSync(tmp, file)
  } catch {}
}

/**
 * 用已下载的 FPK 完成应用内升级。
 * onStep 用于把「暂存/校验/提交」阶段回传给前端。
 */
export async function installFpkInApp({ fpkPath, version, onStep }) {
  const report = (step) => {
    try { onStep?.(step) } catch {}
  }

  report('正在暂存安装包…')
  const staged = await stagePackage(fpkPath)
  if (staged?.appName && staged.appName !== APP_NAME) {
    throw new Error(`安装包应用标识不匹配（${staged.appName}）`)
  }
  if (staged?.version && staged.version !== version) {
    throw new Error(`安装包版本不匹配（${staged.version}）`)
  }
  if (staged?.installed !== true) {
    throw new Error('安装包未通过应用中心校验')
  }
  const packageType = String(staged?.packageType || 'path')
  const stagedVersion = String(staged?.version || version)

  report('正在检查升级环境…')
  const info = await resolveUpdateInfo({ version: stagedVersion, packageType, onStep: report })
  const wizard = info?.wizardInfo || {}
  const installVolumeID = Number(wizard.installedVolumeID || wizard.installVolumeID)
  if (!Number.isInteger(installVolumeID) || installVolumeID <= 0) {
    throw new Error('无法确定应用安装卷，已中止升级')
  }
  const dataVolumeId = Number(wizard.dataVolumeId || wizard.dataVolumeID || installVolumeID)
  const customParameters = Array.isArray(info?.customParameters)
    ? info.customParameters
    : (Array.isArray(wizard.customParameters) ? wizard.customParameters : [])

  writeLastUpdateState({
    status: 'installing',
    version: stagedVersion,
    fileName: path.basename(fpkPath),
    startedAt: Date.now(),
  })

  report('正在提交升级任务…')
  const taskId = await submitUpdateTask({
    version: stagedVersion,
    packageType,
    installVolumeID,
    dataVolumeId: Number.isInteger(dataVolumeId) && dataVolumeId > 0 ? dataVolumeId : installVolumeID,
    apiScope: info?.apiScope ?? wizard.apiScope,
    customParameters,
  })
  writeLastUpdateState({
    status: 'installing',
    version: stagedVersion,
    fileName: path.basename(fpkPath),
    taskId,
    startedAt: Date.now(),
  })

  report('应用即将重启…')
  // 不主动 process.exit：交给应用中心 stop → upgrade → start。
  // 任务失败/空转会在超时后抛错，避免前端永久停在 100%。
  await waitForDaemonTask(taskId, {
    onStep: report,
    timeoutMs: UPDATE_WAIT_MS,
    label: '升级任务',
  })
  // 状态已成功但仍未被 stop：再等一会；仍存活则明确报错，解开卡死 UI
  report('升级完成，等待应用中心重启…')
  await delay(20000)
  throw new Error('升级任务已完成但应用仍未重启，请到应用中心手动启用或安装 FPK')
}
