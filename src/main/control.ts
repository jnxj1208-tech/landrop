import http from 'node:http'
import crypto from 'node:crypto'
import type {
  DeviceInfo,
  IncomingRequest,
  RespondResult,
  SelfInfo,
  SendResult,
  TransferState
} from '@shared/types'

/**
 * 本机控制接口（Local Control API）
 *
 * 只监听 127.0.0.1，供同一台机器上的脚本 / Agent 驱动正在运行的 LanDrop：
 * 查询设备、发起传输、列出并应答收到的传输请求。
 * 所有请求（除 GET /health）都必须携带令牌：`x-landrop-token: <token>` 或 `Authorization: Bearer <token>`。
 */
export interface ControlDeps {
  token: () => string
  self: () => SelfInfo
  devices: () => DeviceInfo[]
  transfers: () => TransferState[]
  incoming: () => IncomingRequest[]
  send: (target: string, paths: string[], opts: { pin?: string }) => Promise<SendResult>
  respondIncoming: (requestId: string, accept: boolean, pin?: string) => RespondResult
}

const MAX_JSON_BYTES = 1024 * 1024
const DEFAULT_CONTROL_PORT = 53318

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
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null)
      } catch {
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

export class ControlServer {
  private server: http.Server | null = null
  actualPort = 0

  constructor(private deps: ControlDeps) {}

  start(preferredPort = DEFAULT_CONTROL_PORT): Promise<number> {
    return new Promise((resolve, reject) => {
      let port = preferredPort
      let attempts = 0
      const listen = (): void => {
        const srv = http.createServer((req, res) => {
          this.handle(req, res).catch((err) => {
            console.error('[control] handler error', err)
            sendJson(res, 500, { ok: false, error: 'internal_error' })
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
        srv.listen(port, '127.0.0.1', () => {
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
      const srv = this.server
      this.server = null
      this.actualPort = 0
      if (!srv) return resolve()
      srv.close(() => resolve())
      try {
        ;(srv as unknown as { closeAllConnections?: () => void }).closeAllConnections?.()
      } catch {
        /* ignore */
      }
      resolve()
    })
  }

  private authorized(req: http.IncomingMessage): boolean {
    const expected = this.deps.token()
    if (!expected) return false
    const rawToken = String(req.headers['x-landrop-token'] || '').trim()
    const auth = String(req.headers['authorization'] || '')
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
    const given = rawToken || bearer
    const a = Buffer.from(given)
    const b = Buffer.from(expected)
    if (a.length !== b.length) return false
    return crypto.timingSafeEqual(a, b)
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', 'http://127.0.0.1')

    if (req.method === 'GET' && url.pathname === '/health') {
      return sendJson(res, 200, { ok: true, app: 'LanDrop', controlPort: this.actualPort })
    }

    if (!this.authorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'unauthorized' })
    }

    if (req.method === 'GET' && url.pathname === '/api/info') {
      return sendJson(res, 200, { ok: true, self: this.deps.self(), controlPort: this.actualPort })
    }

    if (req.method === 'GET' && url.pathname === '/api/devices') {
      return sendJson(res, 200, { ok: true, devices: this.deps.devices() })
    }

    if (req.method === 'GET' && url.pathname === '/api/transfers') {
      return sendJson(res, 200, { ok: true, transfers: this.deps.transfers() })
    }

    if (req.method === 'GET' && url.pathname === '/api/incoming') {
      return sendJson(res, 200, { ok: true, incoming: this.deps.incoming() })
    }

    if (req.method === 'POST' && url.pathname === '/api/send') {
      const body = await readJsonBody(req)
      if (!body) return sendJson(res, 400, { ok: false, error: 'bad_json' })
      const to = typeof body.to === 'string' ? body.to.trim() : ''
      const rawPaths = Array.isArray(body.paths) ? body.paths : []
      const paths = rawPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      const pin = typeof body.pin === 'string' && /^\d{4}$/.test(body.pin) ? body.pin : undefined
      if (!to || paths.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'bad_request' })
      }
      const result = await this.deps.send(to, paths, pin ? { pin } : {})
      return sendJson(res, 200, result)
    }

    if (req.method === 'POST' && url.pathname === '/api/incoming/respond') {
      const body = await readJsonBody(req)
      if (!body) return sendJson(res, 400, { ok: false, error: 'bad_json' })
      const requestId = typeof body.requestId === 'string' ? body.requestId : ''
      const accept = body.accept === true || body.accept === 'true'
      const pin = typeof body.pin === 'string' && /^\d{4}$/.test(body.pin) ? body.pin : undefined
      if (!requestId) return sendJson(res, 400, { ok: false, error: 'bad_request' })
      const result = this.deps.respondIncoming(requestId, accept, pin)
      return sendJson(res, result.ok ? 200 : 409, result)
    }

    sendJson(res, 404, { ok: false, error: 'not_found' })
  }
}