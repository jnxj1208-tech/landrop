#!/usr/bin/env node
// LanDrop CLI — 零依赖，Node.js >= 18
// 用法:
//   landrop list [--timeout 2.5] [--json]
//   landrop info --to <ip[:port]>
//   landrop send <path...> --to <ip[:port]|设备名|设备ID> [--pin 1234] [--name 我的电脑] [--timeout 130]
// 完整协议见 docs/PROTOCOL.md

import dgram from 'node:dgram'
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
let VERSION = '1.1.0'
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'))
  if (pkg.version) VERSION = pkg.version
} catch {
  /* ignore */
}

const DEFAULT_PORT = 53317

const HELP = `LanDrop CLI v${VERSION} — 局域网文件传输命令行工具

用法:
  landrop list [--timeout <秒>]                通过 UDP 广播发现局域网内的 LanDrop 设备
  landrop info --to <ip[:port]>                查询指定 LanDrop 设备的信息
  landrop send <路径...> --to <目标>           发送文件 / 文件夹（目标可为 ip[:port]、设备名或设备 ID）
                [--pin 1234]                   可选 4 位 PIN
                [--name <发送方名称>]          显示给对方的发送方名称（默认主机名）
                [--timeout <秒>]               等待对方接受的超时（默认 130）
  landrop version | help

输出: stdout 始终是 JSON；日志与进度写到 stderr。
退出码: 0 成功 / 1 出错 / 2 对方拒绝或等待超时

示例:
  node cli/landrop.mjs list
  node cli/landrop.mjs info --to 192.168.0.199:53317
  node cli/landrop.mjs send ./report.pdf ./assets --to 192.168.0.199
  node cli/landrop.mjs send a.txt --to "mMacBook-Pro-2" --pin 0420
`

function log(...args) {
  console.error(...args)
}

function parseArgs(argv) {
  const flags = {}
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') {
      rest.push(...argv.slice(i + 1))
      break
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > 0) {
        flags[a.slice(2, eq)] = a.slice(eq + 1)
      } else {
        const key = a.slice(2)
        const next = argv[i + 1]
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next
          i++
        } else {
          flags[key] = true
        }
      }
    } else {
      rest.push(a)
    }
  }
  return { flags, rest }
}

function httpJson(host, port, method, urlPath, { body = null, timeout = 30000, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const h = { ...headers }
    if (body !== null) {
      h['content-type'] = h['content-type'] || 'application/json'
      h['content-length'] = Buffer.byteLength(body)
    }
    const req = http.request({ host, port, path: urlPath, method, headers: h, timeout }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try {
          json = JSON.parse(text)
        } catch {
          json = null
        }
        resolve({ status: res.statusCode || 0, json, text })
      })
    })
    req.on('timeout', () => req.destroy(new Error(`请求超时 (${timeout} ms)`)))
    req.on('error', reject)
    if (body !== null) req.write(body)
    req.end()
  })
}

function isIPv4WithPort(s) {
  return /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.test(String(s || '').trim())
}

function splitHostPort(s, defaultPort = DEFAULT_PORT) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(String(s).trim())
  if (!m) return { host: String(s).trim(), port: defaultPort }
  return { host: m[1], port: Number(m[2] || defaultPort) }
}

function broadcastAddresses() {
  const out = new Set(['255.255.255.255'])
  try {
    const ifaces = os.networkInterfaces()
    for (const list of Object.values(ifaces)) {
      for (const info of list || []) {
        if (info.family !== 'IPv4' || info.internal) continue
        const ip = info.address.split('.').map(Number)
        const mask = String(info.netmask || '').split('.').map(Number)
        if (ip.length !== 4 || mask.length !== 4 || ip.some(Number.isNaN) || mask.some(Number.isNaN)) continue
        const b = ip.map((n, i) => (n | (~mask[i] & 255)) & 255)
        out.add(b.join('.'))
      }
    }
  } catch {
    /* ignore */
  }
  return [...out]
}

/** 通过 UDP 广播探测局域网内的 LanDrop 设备（发一条 LANDROP 广播，对方单播回复到我们的临时端口） */
function discover(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    const found = new Map()
    const selfId = 'CLI' + crypto.randomBytes(5).toString('hex').toUpperCase()
    let timer = null
    let interval = null
    const finish = () => {
      if (timer) clearTimeout(timer)
      if (interval) clearInterval(interval)
      try {
        sock.close()
      } catch {
        /* ignore */
      }
      const list = [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
      resolve(list)
    }
    sock.on('error', (e) => {
      log('[discover] socket error:', e.message)
      finish()
    })
    sock.on('message', (buf, rinfo) => {
      try {
        const m = JSON.parse(buf.toString('utf8'))
        if (!m || m.magic !== 'LANDROP' || m.v !== 1 || !m.id || m.id === selfId) return
        if (m.name === 'landrop-cli' && !found.has(m.id) && m.id === selfId) return
        found.set(m.id, {
          id: String(m.id),
          name: String(m.name || 'Unknown device'),
          platform: String(m.platform || 'unknown'),
          ip: rinfo.address,
          port: Number(m.port) || DEFAULT_PORT
        })
      } catch {
        /* ignore malformed */
      }
    })
    sock.bind(0, () => {
      try {
        sock.setBroadcast(true)
      } catch {
        /* ignore */
      }
      const myPort = sock.address().port
      const msg = Buffer.from(
        JSON.stringify({
          magic: 'LANDROP',
          v: 1,
          id: selfId,
          name: 'landrop-cli',
          platform: process.platform,
          port: myPort
        })
      )
      const send = () => {
        for (const addr of broadcastAddresses()) {
          try {
            sock.send(msg, DEFAULT_PORT, addr, () => {})
          } catch {
            /* ignore */
          }
        }
      }
      send()
      interval = setInterval(send, 600)
      timer = setTimeout(finish, timeoutMs)
    })
  })
}

function cliIdentity(flags) {
  const cfgPath = path.join(os.homedir(), '.landrop-cli.json')
  let cfg = {}
  try {
    cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) || {}
  } catch {
    cfg = {}
  }
  if (!cfg.fromId) {
    cfg.fromId = crypto.randomBytes(6).toString('hex').toUpperCase()
    try {
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8')
    } catch {
      /* ignore */
    }
  }
  return {
    id: String(cfg.fromId),
    name: String(flags.name || os.hostname() || 'landrop-cli').slice(0, 64),
    platform: process.platform
  }
}

/** 展开文件 / 文件夹，文件夹内文件保留相对路径（与桌面端 sender.ts 一致） */
function expandPaths(paths) {
  const out = []
  const walk = (dir, baseDir, depth) => {
    if (depth > 12) return
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const ent of entries) {
      if (ent.name === '.DS_Store' || ent.name === 'Thumbs.db') continue
      const abs = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        walk(abs, baseDir, depth + 1)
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
  for (const p of paths) {
    let st
    try {
      st = fs.statSync(p)
    } catch {
      throw new Error(`文件不存在: ${p}`)
    }
    if (st.isDirectory()) {
      walk(p, path.dirname(path.resolve(p)), 0)
    } else if (st.isFile()) {
      out.push({ abs: path.resolve(p), name: path.basename(p), size: st.size })
    }
  }
  return out
}

function uploadOne(host, port, token, index, file, onProgress) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host,
        port,
        path: `/api/upload?token=${encodeURIComponent(token)}&index=${index}`,
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': file.size
        }
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          let ok = false
          try {
            ok = res.statusCode === 200 && Boolean(JSON.parse(Buffer.concat(chunks).toString('utf8')).ok)
          } catch {
            ok = false
          }
          if (ok) resolve()
          else reject(new Error(`上传失败 (HTTP ${res.statusCode})`))
        })
      }
    )
    req.on('error', reject)
    const stream = fs.createReadStream(file.abs)
    let sent = 0
    let last = 0
    stream.on('data', (chunk) => {
      sent += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length
      const now = Date.now()
      if (now - last >= 200) {
        last = now
        onProgress(sent, file.size)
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

function fmtBytes(n) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function exitWith(code, payload) {
  if (payload !== undefined) console.log(JSON.stringify(payload, null, 2))
  process.exit(code)
}

async function resolveTarget(to, timeoutMs) {
  if (isIPv4WithPort(to)) {
    const { host, port } = splitHostPort(to)
    return { ip: host, port, name: host, id: '', platform: 'unknown' }
  }
  log(`未提供 IP，正在局域网内查找「${to}」…`)
  const devices = await discover(timeoutMs)
  const lower = String(to).toLowerCase()
  const hit =
    devices.find((d) => d.id === to) ||
    devices.find((d) => d.name.toLowerCase() === lower) ||
    devices.find((d) => d.name.toLowerCase().includes(lower))
  if (!hit) {
    const names = devices.map((d) => `${d.name} (${d.ip}:${d.port})`).join('、') || '无'
    throw new Error(`找不到设备「${to}」。当前发现: ${names}`)
  }
  return hit
}

async function cmdList(flags) {
  const timeoutMs = Math.max(0.3, Number(flags.timeout) || 2.5) * 1000
  log(`正在扫描局域网（${(timeoutMs / 1000).toFixed(1)}s）…`)
  const devices = await discover(timeoutMs)
  return { ok: true, devices }
}

async function cmdInfo(flags) {
  const to = flags.to
  if (!to || to === true) throw new Error('缺少 --to <ip[:port]>')
  const { host, port } = splitHostPort(to)
  const r = await httpJson(host, port, 'GET', '/api/info', { timeout: 5000 })
  if (r.status !== 200 || !r.json) throw new Error(`无法读取 ${host}:${port}/api/info (HTTP ${r.status})`)
  return { ok: true, ip: host, port, info: r.json }
}

async function cmdSend(rest, flags) {
  if (rest.length === 0) throw new Error('缺少要发送的文件或文件夹路径')
  const to = flags.to
  if (!to || to === true) throw new Error('缺少 --to <ip[:port]|设备名|设备ID>')
  let pin
  if (flags.pin !== undefined && flags.pin !== true) {
    pin = String(flags.pin)
    if (!/^\d{4}$/.test(pin)) throw new Error('--pin 必须是 4 位数字')
  }

  const target = await resolveTarget(to, 2500)
  const host = target.ip
  const port = target.port
  const acceptTimeoutMs = Math.max(5, Number(flags.timeout) || 130) * 1000
  const me = cliIdentity(flags)
  const files = expandPaths(rest)
  if (files.length === 0) throw new Error('没有可发送的文件')
  const totalSize = files.reduce((a, f) => a + f.size, 0)

  log(`发送 ${files.length} 个文件（${fmtBytes(totalSize)}）到 ${target.name || host} ${host}:${port} …`)

  // 1) POST /api/request —— 长轮询等待对方接受
  const reqBody = JSON.stringify({
    fromId: me.id,
    fromName: me.name,
    fromPlatform: me.platform,
    files: files.map((f) => ({ name: f.name, size: f.size })),
    totalSize,
    pin
  })
  let resp
  try {
    resp = await httpJson(host, port, 'POST', '/api/request', { body: reqBody, timeout: acceptTimeoutMs })
  } catch (e) {
    throw new Error(`无法连接 ${host}:${port}：${e && e.message ? e.message : e}`)
  }
  if (resp.status === 400) {
    const err = new Error(`对方拒绝了请求参数 (${(resp.json && resp.json.error) || 'bad_request'})`)
    err.exitCode = 1
    throw err
  }
  const accepted = Boolean(resp.json && resp.json.accepted)
  const token = String((resp.json && resp.json.token) || '')
  if (!accepted || !token) {
    log('对方拒绝或等待超时')
    return { exitCode: 2, payload: { ok: false, error: 'declined', to: { name: target.name, ip: host, port }, files: files.map((f) => ({ name: f.name, size: f.size })) } }
  }

  // 2) 逐个 POST /api/upload?token=..&index=N
  log('对方已接受，开始上传…')
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    let lastShown = -1
    await uploadOne(host, port, token, i, f, (sent, size) => {
      const pct = size > 0 ? Math.floor((sent / size) * 100) : 100
      if (pct !== lastShown) {
        lastShown = pct
        process.stderr.write(`\r[${i + 1}/${files.length}] ${f.name}  ${fmtBytes(sent)} / ${fmtBytes(size)}  ${pct}%   `)
      }
    })
    process.stderr.write('\n')
  }

  return {
    exitCode: 0,
    payload: {
      ok: true,
      to: { id: target.id, name: target.name, ip: host, port },
      files: files.map((f) => ({ name: f.name, size: f.size })),
      totalSize
    }
  }
}

async function main() {
  const { flags, rest } = parseArgs(process.argv.slice(2))
  const cmd = rest.shift()
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.error(HELP)
    return { exitCode: cmd ? 0 : 1 }
  }
  if (cmd === 'version' || cmd === '--version' || cmd === '-v') {
    return { exitCode: 0, payload: { ok: true, name: 'landrop-cli', version: VERSION } }
  }
  if (cmd === 'list') {
    const out = await cmdList(flags)
    if (!flags.json) log(out.devices.length ? out.devices.map((d) => `${d.name}  ${d.platform}  ${d.ip}:${d.port}  [${d.id}]`).join('\n') : '没有发现设备')
    return { exitCode: 0, payload: out }
  }
  if (cmd === 'info') {
    return { exitCode: 0, payload: await cmdInfo(flags) }
  }
  if (cmd === 'send') {
    const out = await cmdSend(rest, flags)
    return out
  }
  throw new Error(`未知命令: ${cmd}（运行 landrop help 查看用法）`)
}

main()
  .then((r) => exitWith(r.exitCode, r.payload))
  .catch((e) => {
    log(`错误: ${e && e.message ? e.message : e}`)
    exitWith(e && e.exitCode ? e.exitCode : 1, { ok: false, error: e && e.message ? e.message : String(e) })
  })