import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type {
  HistoryItem,
  IncomingRequest,
  SelfInfo,
  TransferState
} from '@shared/types'

export interface ServerDeps {
  self: () => SelfInfo
  isTrusted: (id: string) => boolean
  autoAcceptTrusted: () => boolean
  downloadsDir: () => string
  onIncoming: (r: IncomingRequest) => void
  onIncomingResolved: (p: { requestId: string; accepted: boolean }) => void
  onTransfer: (t: TransferState) => void
  onHistory: (item: HistoryItem) => void
}

interface FileMeta {
  name: string
  size: number
}

interface Pending {
  requestId: string
  fromId: string
  fromName: string
  files: FileMeta[]
  totalSize: number
  pin?: string
  expiresAt: number
  timer: NodeJS.Timeout
  res: http.ServerResponse
  settled: boolean
}

interface UploadToken {
  token: string
  fromId: string
  fromName: string
  files: FileMeta[]
  received: Set<number>
  createdAt: number
  state: TransferState
}

const REQUEST_TIMEOUT_MS = 120_000
const MAX_JSON_BYTES = 1024 * 1024

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    let aborted = false
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_JSON_BYTES) {
        aborted = true
        req.destroy()
        resolve(null)
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (aborted) return
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded) return
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store'
  })
  res.end(text)
}

/** 把对端给的相对文件名拆成安全的路径段，去掉 .. 与非法字符 */
export function safeRelSegments(name: string): string[] {
  const rawSegments = String(name || '')
    .replace(/\\/g, '/')
    .split('/')
  const segments: string[] = []
  for (const raw of rawSegments) {
    let s = raw.replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim()
    if (!s || s === '.' || s === '..') continue
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s)) s = '_' + s
    segments.push(s.slice(0, 180))
  }
  if (segments.length === 0) segments.push('file')
  return segments
}

function uniquePath(dest: string): string {
  if (!fs.existsSync(dest)) return dest
  const ext = path.extname(dest)
  const base = dest.slice(0, dest.length - ext.length)
  for (let i = 1; i < 1000; i++) {
    const p = `${base} (${i})${ext}`
    if (!fs.existsSync(p)) return p
  }
  return `${base} (${Date.now()})${ext}`
}

export class TransferServer {
  private server: http.Server | null = null
  private pending = new Map<string, Pending>()
  private tokens = new Map<string, UploadToken>()
  actualPort = 0

  constructor(private deps: ServerDeps) {}

  start(preferredPort: number): Promise<number> {
    return new Promise((resolve, reject) => {
      let port = preferredPort
      let attempts = 0
      const listen = (): void => {
        const srv = http.createServer((req, res) => {
          this.handle(req, res).catch((err) => {
            console.error('[server] handler error', err)
            sendJson(res, 500, { ok: false })
          })
        })
        srv.on('error', (err: NodeJS.ErrnoException) => {
          if (err.code === 'EADDRINUSE' && attempts < 12) {
            attempts += 1
            port += 1
            listen()
          } else {
            reject(err)
          }
        })
        srv.listen(port, '0.0.0.0', () => {
          this.server = srv
          this.actualPort = port
          resolve(port)
        })
      }
      listen()
    })
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      for (const p of this.pending.values()) {
        if (!p.settled) this.settle(p, false)
      }
      this.tokens.clear()
      const srv = this.server
      this.server = null
      if (!srv) return resolve()
      srv.close(() => resolve())
      // 强制关闭 keep-alive 连接，避免 close 一直挂起
      try {
        ;(srv as unknown as { closeAllConnections?: () => void }).closeAllConnections?.()
      } catch {
        /* ignore */
      }
      resolve()
    })
  }

  respondIncoming(
    requestId: string,
    accept: boolean,
    pin?: string
  ): { ok: boolean; error?: 'wrong_pin' | 'expired' | 'not_found' } {
    const p = this.pending.get(requestId)
    if (!p || p.settled) return { ok: false, error: 'not_found' }
    if (accept && p.pin && pin !== p.pin) return { ok: false, error: 'wrong_pin' }
    this.settle(p, accept)
    return { ok: true }
  }

  private settle(p: Pending, accept: boolean): void {
    if (p.settled) return
    p.settled = true
    clearTimeout(p.timer)
    this.pending.delete(p.requestId)
    if (accept) {
      const token = crypto.randomUUID()
      const state: TransferState = {
        id: token,
        direction: 'received',
        deviceId: p.fromId,
        deviceName: p.fromName,
        files: p.files.map((f) => ({ name: f.name, size: f.size, transferred: 0 })),
        fileIndex: 0,
        status: 'active',
        speed: 0,
        etaSec: null,
        createdAt: Date.now()
      }
      this.tokens.set(token, {
        token,
        fromId: p.fromId,
        fromName: p.fromName,
        files: p.files,
        received: new Set(),
        createdAt: Date.now(),
        state
      })
      sendJson(p.res, 200, { accepted: true, token })
    } else {
      sendJson(p.res, 200, { accepted: false })
    }
    this.deps.onIncomingResolved({ requestId: p.requestId, accepted: accept })
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', 'http://localhost')
    if (req.method === 'GET' && url.pathname === '/api/info') {
      const self = this.deps.self()
      return sendJson(res, 200, { id: self.id, name: self.name, platform: self.platform, port: self.port })
    }
    if (req.method === 'POST' && url.pathname === '/api/request') {
      return this.handleRequest(req, res)
    }
    if (req.method === 'POST' && url.pathname === '/api/upload') {
      return this.handleUpload(req, res, url)
    }
    sendJson(res, 404, { ok: false, error: 'not_found' })
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const body = await readJsonBody(req)
    if (!body) return sendJson(res, 400, { accepted: false, error: 'bad_json' })
    const fromId = String(body.fromId || '')
    const fromName = String(body.fromName || 'Unknown device').slice(0, 64)
    const fromPlatform = String(body.fromPlatform || 'unknown')
    const rawFiles = Array.isArray(body.files) ? (body.files as FileMeta[]) : []
    const files: FileMeta[] = rawFiles
      .filter((f) => f && typeof f.name === 'string')
      .slice(0, 500)
      .map((f) => ({ name: String(f.name).slice(0, 400), size: Math.max(0, Number(f.size) || 0) }))
    if (!fromId || files.length === 0) {
      return sendJson(res, 400, { accepted: false, error: 'bad_request' })
    }
    const totalSize = files.reduce((a, f) => a + f.size, 0)
    const pin = typeof body.pin === 'string' && /^\d{4}$/.test(body.pin) ? body.pin : undefined

    const trusted = this.deps.isTrusted(fromId)
    if (trusted && this.deps.autoAcceptTrusted()) {
      const fake: Pending = {
        requestId: crypto.randomUUID(),
        fromId,
        fromName,
        files,
        totalSize,
        pin,
        expiresAt: Date.now(),
        timer: setTimeout(() => {}, 0),
        res,
        settled: false
      }
      clearTimeout(fake.timer)
      this.settle(fake, true)
      return
    }

    const requestId = crypto.randomUUID()
    const expiresAt = Date.now() + REQUEST_TIMEOUT_MS
    const timer = setTimeout(() => {
      const p = this.pending.get(requestId)
      if (p && !p.settled) this.settle(p, false)
    }, REQUEST_TIMEOUT_MS)
    const p: Pending = {
      requestId,
      fromId,
      fromName,
      files,
      totalSize,
      pin,
      expiresAt,
      timer,
      res,
      settled: false
    }
    this.pending.set(requestId, p)
    // 发送方提前断开（关闭 App / 取消）→ 清掉等待
    res.on('close', () => {
      if (!p.settled) {
        p.settled = true
        clearTimeout(p.timer)
        this.pending.delete(requestId)
        this.deps.onIncomingResolved({ requestId, accepted: false })
      }
    })
    this.deps.onIncoming({
      requestId,
      fromId,
      fromName,
      fromPlatform,
      fromIp: String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''),
      files,
      totalSize,
      hasPin: Boolean(pin),
      expiresAt,
      trusted
    })
  }

  private handleUpload(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
    const token = url.searchParams.get('token') || ''
    const index = Number(url.searchParams.get('index'))
    const t = this.tokens.get(token)
    if (!t || !Number.isInteger(index) || index < 0 || index >= t.files.length) {
      req.resume()
      return sendJson(res, 404, { ok: false, error: 'bad_token' })
    }
    const meta = t.files[index]
    const segments = safeRelSegments(meta.name)
    const baseDir = this.deps.downloadsDir()
    const dest = uniquePath(path.join(baseDir, ...segments))
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
    } catch (e) {
      req.resume()
      return sendJson(res, 500, { ok: false, error: String(e) })
    }

    const out = fs.createWriteStream(dest)
    let bytes = 0
    let lastEmit = 0
    let lastBytes = 0
    let lastTime = Date.now()
    let finished = false

    t.state.fileIndex = index
    t.state.status = 'active'
    t.state.error = undefined
    this.deps.onTransfer({ ...t.state, files: t.state.files.map((f) => ({ ...f })) })

    const fail = (err: unknown): void => {
      if (finished) return
      finished = true
      try {
        out.destroy()
      } catch {
        /* ignore */
      }
      fs.unlink(dest, () => {})
      t.state.status = 'failed'
      t.state.error = String(err)
      this.deps.onTransfer({ ...t.state, files: t.state.files.map((f) => ({ ...f })) })
      this.deps.onHistory({
        id: crypto.randomUUID(),
        name: meta.name,
        direction: 'received',
        deviceId: t.fromId,
        deviceName: t.fromName,
        size: meta.size,
        date: Date.now(),
        status: 'failed'
      })
      sendJson(res, 500, { ok: false, error: 'write_failed' })
    }

    const emitProgress = (): void => {
      const now = Date.now()
      const dt = (now - lastTime) / 1000
      if (dt <= 0) return
      t.state.files[index].transferred = bytes
      t.state.speed = Math.round((bytes - lastBytes) / dt)
      const totalRemaining =
        t.state.files.reduce((a, f) => a + f.size, 0) -
        t.state.files.reduce((a, f, i) => a + (i === index ? bytes : f.transferred), 0)
      t.state.etaSec = t.state.speed > 0 ? Math.max(0, Math.round(totalRemaining / t.state.speed)) : null
      lastBytes = bytes
      lastTime = now
      this.deps.onTransfer({ ...t.state, files: t.state.files.map((f) => ({ ...f })) })
    }

    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      const now = Date.now()
      if (now - lastEmit >= 250) {
        lastEmit = now
        emitProgress()
      }
    })
    req.on('error', (err) => fail(err))
    out.on('error', (err) => fail(err))
    req.pipe(out)

    out.on('finish', () => {
      if (finished) return
      finished = true
      t.state.files[index].transferred = bytes
      t.received.add(index)
      t.state.speed = 0
      t.state.etaSec = null
      this.deps.onHistory({
        id: crypto.randomUUID(),
        name: meta.name,
        direction: 'received',
        deviceId: t.fromId,
        deviceName: t.fromName,
        size: bytes,
        date: Date.now(),
        status: 'completed',
        path: dest
      })
      const allDone = t.received.size >= t.files.length
      t.state.status = allDone ? 'completed' : 'active'
      this.deps.onTransfer({ ...t.state, files: t.state.files.map((f) => ({ ...f })) })
      sendJson(res, 200, { ok: true })
      if (allDone) this.tokens.delete(token)
    })
  }
}