/**
 * 主线程 → 慢速 I/O 工作线程的调用桥。
 *
 * 设计目标：
 * 1. 任何慢挂载上的同步文件操作都不在主线程执行，避免 Web / WS 卡死；
 * 2. 单个任务超时即终止并重建 worker，不让卡住的挂载拖垮后续请求；
 * 3. worker 不可用（老运行环境、线程被禁）时透明回退到调用方提供的异步实现。
 *
 * 环境变量：
 *   LEMON_IO_WORKER=0            禁用工作线程（回退主线程）
 *   LEMON_IO_WORKER_TIMEOUT_MS   单任务超时，默认 300000（5 分钟）
 */
import { Worker } from 'worker_threads'

const WORKER_URL = new URL('./ioWorker.js', import.meta.url)

function envInt(name, fallback) {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

export const IO_WORKER_ENABLED = String(process.env.LEMON_IO_WORKER ?? '1') !== '0'
export const IO_WORKER_TIMEOUT_MS = envInt('LEMON_IO_WORKER_TIMEOUT_MS', 5 * 60 * 1000)

/** @type {Worker | null} */
let worker = null
let sequence = 0
/** @type {Map<number, {resolve: Function, reject: Function, timer: any, kind: string}>} */
const pending = new Map()
let disabledAfterFailures = 0
let disabledUntil = 0
/** 连续失败后暂停使用 worker 的时长：给卡住的挂载一点恢复时间（不会无限禁用） */
const DISABLE_COOLDOWN_MS = 60 * 1000

function rejectAll(error) {
  for (const [id, job] of pending) {
    clearTimeout(job.timer)
    job.reject(error)
    pending.delete(id)
  }
}

function teardownWorker() {
  if (!worker) return
  const dead = worker
  worker = null
  try {
    dead.removeAllListeners()
  } catch {}
  try {
    dead.terminate()
  } catch {}
}

function ensureWorker() {
  if (worker) return worker

  const next = new Worker(WORKER_URL, { type: 'module' })
  worker = next

  next.on('message', (message) => {
    const job = pending.get(message?.id)
    if (!job) return
    pending.delete(message.id)
    clearTimeout(job.timer)
    if (message.ok) job.resolve(message.data)
    else job.reject(new Error(message.error || `IO 任务 ${job.kind} 失败`))
  })

  next.on('error', (error) => {
    rejectAll(error || new Error('IO 工作线程异常'))
    teardownWorker()
  })

  next.on('exit', () => {
    rejectAll(new Error('IO 工作线程已退出'))
    worker = null
  })

  return next
}

/** 向工作线程投递一个任务并等待结果 */
function postToWorker(kind, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!IO_WORKER_ENABLED) {
      reject(new Error('IO 工作线程已禁用'))
      return
    }
    if (disabledAfterFailures >= 3) {
      if (Date.now() < disabledUntil) {
        reject(new Error('IO 工作线程连续失败，已暂时停用'))
        return
      }
      // 冷却结束：重置计数再试一次，避免永久禁用
      disabledAfterFailures = 0
      disabledUntil = 0
    }

    let active
    try {
      active = ensureWorker()
    } catch (e) {
      reject(e)
      return
    }

    const id = ++sequence
    const timer = setTimeout(() => {
      pending.delete(id)
      // 超时说明这个 worker 正卡在某个挂载点上，直接丢弃重建
      disabledAfterFailures += 1
      if (disabledAfterFailures >= 3) disabledUntil = Date.now() + DISABLE_COOLDOWN_MS
      teardownWorker()
      reject(new Error(`IO 任务 ${kind} 超时（${timeoutMs}ms）`))
    }, timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()

    pending.set(id, { resolve, reject, timer, kind })
    try {
      active.postMessage({ id, kind, payload })
    } catch (e) {
      pending.delete(id)
      clearTimeout(timer)
      reject(e)
    }
  })
}

/**
 * 执行一个慢速 I/O 任务。
 * @param {string} kind 任务类型（见 ioWorker.js）
 * @param {object} payload 任务参数
 * @param {{timeoutMs?: number, fallback?: () => any}} options
 *        fallback 只在 worker 失败/超时/禁用时调用，必须是异步安全的实现。
 */
export async function runIoJob(kind, payload, options = {}) {
  const timeoutMs = options.timeoutMs ?? IO_WORKER_TIMEOUT_MS
  if (IO_WORKER_ENABLED) {
    try {
      const data = await postToWorker(kind, payload, timeoutMs)
      disabledAfterFailures = 0
      return data
    } catch (e) {
      console.warn(`[io-worker] ${kind} 失败，回退主线程: ${e?.message || e}`)
    }
  }
  if (typeof options.fallback !== 'function') {
    throw new Error(`IO 任务 ${kind} 失败，且未提供回退实现`)
  }
  return options.fallback()
}

/** 关闭工作线程（进程退出或测试收尾时调用） */
export function shutdownIoWorker() {
  rejectAll(new Error('IO 工作线程正在关闭'))
  teardownWorker()
}

/** 供测试/诊断：当前 worker 是否在运行、积压任务数 */
export function getIoWorkerStatus() {
  return {
    enabled: IO_WORKER_ENABLED,
    running: Boolean(worker),
    pending: pending.size,
    timeoutMs: IO_WORKER_TIMEOUT_MS,
    disabledAfterFailures,
  }
}
