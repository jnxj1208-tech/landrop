import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type {
  DeviceInfo,
  HistoryItem,
  SelfInfo,
  SendResult,
  TransferState
} from '@shared/types'

export interface SenderDeps {
  self: () => SelfInfo
  onTransfer: (t: TransferState) => void
  onHistory: (item: HistoryItem) => void
}

interface LocalFile {
  abs: string
  name: string
  size: number
}

function walk(dir: string, baseDir: string, out: LocalFile[], depth = 0): void {
  if (depth > 12) return
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const ent of entries) {
    if (ent.name === '.DS_Store' || ent.name === 'Thumbs.db') continue
    const abs = path.join(dir, ent.name)
    if (ent.isDirectory()) {
      walk(abs, baseDir, out, depth + 1)
    } else if (ent.isFile()) {
      try {
        const st = fs.statSync(abs)
        const rel = path.relative(baseDir, abs).split(path.sep).join('/')
        out.push({ abs, name: rel, size: st.size })
      } catch {
        /* skip unreadable */
      }
    }
  }
}

export function expandPaths(paths: string[]): LocalFile[] {
  const out: LocalFile[] = []
  for (const p of paths) {
    try {
      const st = fs.statSync(p)
      if (st.isDirectory()) {
        const base = path.dirname(p)
        walk(p, base, out)
      } else if (st.isFile()) {
        out.push({ abs: p, name: path.basename(p), size: st.size })
      }
    } catch {
      /* skip missing */
    }
  }
  return out
}

interface JsonResponse {
  status: number
  json: Record<string, unknown> | null
}

function httpJson(
  device: DeviceInfo,
  method: string,
  urlPath: string,
  body: string | null,
  timeoutMs: number
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | number> = {}
    if (body !== null) {
      headers['content-type'] = 'application/json'
      headers['content-length'] = Buffer.byteLength(body)
    }
    const req = http.request(
      { host: device.ip, port: device.port, path: urlPath, method, headers, timeout: timeoutMs },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          let json: Record<string, unknown> | null = null
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
          } catch {
            json = null
          }
          resolve({ status: res.statusCode || 0, json })
        })
      }
    )
    req.on('timeout', () => {
      req.destroy(new Error('timeout'))
    })
    req.on('error', (err) => reject(err))
    if (body !== null) req.write(body)
    req.end()
  })
}

function cloneState(s: TransferState): TransferState {
  return { ...s, files: s.files.map((f) => ({ ...f })) }
}

export async function sendFiles(
  device: DeviceInfo,
  paths: string[],
  opts: { pin?: string },
  deps: SenderDeps
): Promise<SendResult> {
  const files = expandPaths(paths)
  if (files.length === 0) return { ok: false, error: 'no_files' }

  const self = deps.self()
  const id = crypto.randomUUID()
  const totalSize = files.reduce((a, f) => a + f.size, 0)
  const state: TransferState = {
    id,
    direction: 'sent',
    deviceId: device.id,
    deviceName: device.name,
    files: files.map((f) => ({ name: f.name, size: f.size, transferred: 0 })),
    fileIndex: 0,
    status: 'requesting',
    speed: 0,
    etaSec: null,
    createdAt: Date.now()
  }
  deps.onTransfer(cloneState(state))

  // 1) 发送传输请求，等对方接受（可能带 PIN 校验）
  let token = ''
  try {
    const body = JSON.stringify({
      fromId: self.id,
      fromName: self.name,
      fromPlatform: self.platform,
      files: files.map((f) => ({ name: f.name, size: f.size })),
      totalSize,
      pin: opts.pin
    })
    const r = await httpJson(device, 'POST', '/api/request', body, 130_000)
    const accepted = Boolean(r.json && r.json.accepted)
    token = String((r.json && r.json.token) || '')
    if (!accepted || !token) {
      state.status = 'declined'
      deps.onTransfer(cloneState(state))
      return { ok: false, error: 'declined' }
    }
  } catch (e) {
    state.status = 'failed'
    state.error = e instanceof Error ? e.message : String(e)
    deps.onTransfer(cloneState(state))
    return { ok: false, error: state.error }
  }

  // 2) 逐个上传文件
  state.status = 'active'
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    state.fileIndex = i
    deps.onTransfer(cloneState(state))
    try {
      await uploadOne(device, token, i, f, state, deps)
    } catch (e) {
      state.status = 'failed'
      state.error = e instanceof Error ? e.message : String(e)
      deps.onTransfer(cloneState(state))
      deps.onHistory({
        id: crypto.randomUUID(),
        name: f.name,
        direction: 'sent',
        deviceId: device.id,
        deviceName: device.name,
        size: f.size,
        date: Date.now(),
        status: 'failed',
        path: f.abs
      })
      return { ok: false, error: state.error }
    }
    state.files[i].transferred = f.size
    deps.onTransfer(cloneState(state))
    deps.onHistory({
      id: crypto.randomUUID(),
      name: f.name,
      direction: 'sent',
      deviceId: device.id,
      deviceName: device.name,
      size: f.size,
      date: Date.now(),
      status: 'completed',
      path: f.abs
    })
  }

  state.status = 'completed'
  state.speed = 0
  state.etaSec = null
  deps.onTransfer(cloneState(state))
  return { ok: true }
}

function uploadOne(
  device: DeviceInfo,
  token: string,
  index: number,
  file: LocalFile,
  state: TransferState,
  deps: SenderDeps
): Promise<void> {
  return new Promise((resolve, reject) => {
    const urlPath = `/api/upload?token=${encodeURIComponent(token)}&index=${index}`
    const req = http.request(
      {
        host: device.ip,
        port: device.port,
        path: urlPath,
        method: 'POST',
        headers: { 'content-length': file.size, 'content-type': 'application/octet-stream' }
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          let ok = false
          try {
            ok = res.statusCode === 200 && Boolean(JSON.parse(Buffer.concat(chunks).toString('utf8')).ok)
          } catch {
            ok = false
          }
          if (ok) resolve()
          else reject(new Error(`upload failed (HTTP ${res.statusCode})`))
        })
      }
    )
    req.on('error', (err) => reject(err))

    const stream = fs.createReadStream(file.abs)
    let sent = 0
    let lastBytes = 0
    let lastTime = Date.now()
    let lastEmit = 0

    const totalRemainingBase =
      state.files.reduce((a, f) => a + f.size, 0) -
      state.files.reduce((a, f, i) => a + (i < index ? f.size : 0), 0)

    stream.on('data', (chunk: Buffer | string) => {
      sent += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length
      const now = Date.now()
      if (now - lastEmit >= 250) {
        lastEmit = now
        const dt = (now - lastTime) / 1000
        if (dt > 0) {
          state.files[index].transferred = sent
          state.speed = Math.round((sent - lastBytes) / dt)
          const remaining = Math.max(0, totalRemainingBase - sent)
          state.etaSec = state.speed > 0 ? Math.round(remaining / state.speed) : null
          lastBytes = sent
          lastTime = now
        }
        deps.onTransfer(cloneState(state))
      }
    })
    stream.on('error', (err) => {
      req.destroy()
      reject(err)
    })
    req.on('close', () => {
      if (!stream.destroyed) stream.destroy()
    })
    stream.pipe(req)
  })
}