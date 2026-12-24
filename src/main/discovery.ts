import dgram from 'node:dgram'
import os from 'node:os'
import { EventEmitter } from 'node:events'
import type { DeviceInfo, SelfInfo } from '@shared/types'

interface Announce {
  magic: 'LANDROP'
  v: 1
  id: string
  name: string
  platform: string
  port: number
  trustedOnly?: boolean
  reply?: boolean
}

const OFFLINE_AFTER_MS = 9000
const ANNOUNCE_INTERVAL_MS = 2000

function broadcastAddresses(): string[] {
  const out = new Set<string>(['255.255.255.255'])
  try {
    const ifaces = os.networkInterfaces()
    for (const list of Object.values(ifaces)) {
      for (const info of list || []) {
        if (info.family !== 'IPv4' || info.internal) continue
        const ip = info.address.split('.').map(Number)
        const mask = info.netmask.split('.').map(Number)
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

export class Discovery extends EventEmitter {
  private sock: dgram.Socket | null = null
  private timer: NodeJS.Timeout | null = null
  private devices = new Map<string, DeviceInfo>()
  private started = false

  constructor(
    private port: number,
    private getSelf: () => SelfInfo,
    private isTrusted: (id: string) => boolean,
    private isTrustedOnly: () => boolean
  ) {
    super()
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    this.sock.on('error', (err) => {
      console.error('[discovery] socket error', err.message)
    })
    this.sock.on('message', (buf, rinfo) => this.onMessage(buf, rinfo.address))
    this.sock.bind(this.port, () => {
      try {
        this.sock?.setBroadcast(true)
      } catch {
        /* ignore */
      }
      this.announce()
    })
    this.timer = setInterval(() => {
      this.announce()
      this.prune()
    }, ANNOUNCE_INTERVAL_MS)
  }

  stop(): void {
    this.started = false
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    try {
      this.sock?.close()
    } catch {
      /* ignore */
    }
    this.sock = null
    this.devices.clear()
    this.emit('update', this.list())
  }

  list(): DeviceInfo[] {
    return [...this.devices.values()]
      .map((d) => ({ ...d, trusted: this.isTrusted(d.id) }))
      .sort((a, b) => Number(b.trusted) - Number(a.trusted) || a.name.localeCompare(b.name))
  }

  /** 手动触发一次广播（UI 上的 Refresh） */
  refresh(): void {
    this.announce()
  }

  private announce(): void {
    if (!this.sock) return
    const self = this.getSelf()
    const msg: Announce = {
      magic: 'LANDROP',
      v: 1,
      id: self.id,
      name: self.name,
      platform: self.platform,
      port: self.port,
      trustedOnly: this.isTrustedOnly()
    }
    const buf = Buffer.from(JSON.stringify(msg))
    for (const addr of broadcastAddresses()) {
      try {
        this.sock.send(buf, this.port, addr, () => {
          /* ignore errors */
        })
      } catch {
        /* ignore */
      }
    }
  }

  private onMessage(buf: Buffer, ip: string): void {
    let msg: Announce
    try {
      msg = JSON.parse(buf.toString('utf8')) as Announce
    } catch {
      return
    }
    if (!msg || msg.magic !== 'LANDROP' || msg.v !== 1 || !msg.id) return
    const self = this.getSelf()
    if (msg.id === self.id) return

    // 隐藏设备（仅信任可见）：未信任时丢弃其广播
    if (msg.trustedOnly && !this.isTrusted(msg.id)) {
      if (this.devices.delete(msg.id)) this.emit('update', this.list())
      return
    }

    const prev = this.devices.get(msg.id)
    const next: DeviceInfo = {
      id: msg.id,
      name: String(msg.name || 'Unknown device').slice(0, 64),
      platform: String(msg.platform || 'unknown'),
      ip,
      port: Number(msg.port) || this.port,
      lastSeen: Date.now(),
      trusted: this.isTrusted(msg.id)
    }
    const changed =
      !prev ||
      prev.ip !== next.ip ||
      prev.port !== next.port ||
      prev.name !== next.name ||
      prev.platform !== next.platform ||
      prev.trusted !== next.trusted
    this.devices.set(msg.id, next)
    if (changed) this.emit('update', this.list())

    // 单播回应，让新上线的设备立刻看到我们（reply 不再触发回应，避免风暴）
    if (!msg.reply && this.sock) {
      const reply: Announce = {
        magic: 'LANDROP',
        v: 1,
        id: self.id,
        name: self.name,
        platform: self.platform,
        port: self.port,
        trustedOnly: this.isTrustedOnly(),
        reply: true
      }
      try {
        this.sock.send(Buffer.from(JSON.stringify(reply)), next.port, ip, () => {})
      } catch {
        /* ignore */
      }
    }
  }

  private prune(): void {
    const now = Date.now()
    let changed = false
    for (const [id, d] of this.devices) {
      if (now - d.lastSeen > OFFLINE_AFTER_MS) {
        this.devices.delete(id)
        changed = true
      }
    }
    if (changed) this.emit('update', this.list())
  }
}