/**
 * AI 读白板时看得到手写（task-7e7ls）：board_list 除了卡片，再给手写一共几笔、在哪几块（挨着哪几张卡）、最后改的时间，
 * 和一张缩略图（卡片画成灰框、手写照颜色画；Claude Code、Codex、Gemini、OpenCode 的 MCP 结果都收图，一把 Key 那几家只拿到字）。
 * 卡片的位置用 board_list 那一份（board-ops.ts 的 summarize，挂在卡上的手写跟着卡），笔画点用 @cn/format 的 decodePoints，不另认一套。
 * 列里的卡没有坐标：按列里的先后往下排、高度照 estimateHeight 估（和白板没开着时 AI 排整齐估的一样）。
 */
import { deflateSync } from 'node:zlib'
import { decodePoints, inkColor, inkContent, inkGroups, inkStrokes, parseInk } from '@cn/format'
import { type BoardSummary, estimateHeight } from './board-ops'

export interface InkRegion {
  x: number
  y: number
  w: number
  h: number
  strokes: number
  /** 挨着的卡（id） */
  near: string[]
}

export interface InkSummary {
  /** 一共几笔（笔迹文件里的全部；挂在删掉的卡上的不画，也算） */
  strokes: number
  decor: number
  /** 手写占的范围（白板坐标） */
  box: { x: number; y: number; w: number; h: number } | null
  regions: InkRegion[]
  /** 笔迹文件最后改的时间（ISO，本机时区） */
  updated: string | null
}

type Rect = { x: number; y: number; w: number; h: number }

/** 每张卡在白板上大概的位置：空白处的照坐标，列里的按先后往下排 */
export function cardRects(s: BoardSummary): Map<string, Rect> {
  const out = new Map<string, Rect>()
  const text = new Map(s.cards.map((c) => [c.id, c.text]))
  for (const c of s.cards) if (c.x !== undefined && c.y !== undefined) out.set(c.id, { x: c.x, y: c.y, w: c.w ?? 280, h: estimateHeight(c.text, c.w ?? 280) })
  for (const col of s.columns) {
    let y = col.y + 52
    for (const id of col.cards) {
      const h = estimateHeight(text.get(id) ?? '', col.w - 24)
      out.set(id, { x: col.x + 12, y, w: col.w - 24, h })
      y += h + 8
    }
  }
  return out
}

interface Line {
  color: string
  alpha: number
  pts: { x: number; y: number; w: number }[]
}

/** 笔画换成白板坐标的折线；挂在卡上的组加上那张卡的左上角，卡找不到（删了）的不画；读 PDF 的组（pg）不算 */
function inkLines(ink: string, cards: Map<string, Rect>): Line[] {
  const doc = parseInk(ink)
  const groups = inkGroups(doc)
  const out: Line[] = []
  for (const s of inkStrokes(doc)) {
    const g = groups.get(s.g)
    if (!g || g.pg !== undefined) continue
    const base = g.on ? cards.get(g.on) : { x: 0, y: 0 }
    if (!base) continue
    const pts = decodePoints(s.p)
    if (!pts?.length) continue
    out.push({ color: inkColor(s.c), alpha: s.pen === 'marker' ? 0.45 : 1, pts: pts.map((p) => ({ x: base.x + g.x + p.x, y: base.y + g.y + p.y, w: p.w })) })
  }
  return out
}

const boxOf = (pts: { x: number; y: number }[]): Rect => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of pts) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
const gap = (a: Rect, b: Rect) => Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h))
const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
const round = (r: Rect): Rect => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) })

/** 离得近的笔画并成一块（隔得不到 150 的算一块），按笔数从多到少，最多 8 块 */
function regionsOf(lines: Line[], cards: Map<string, Rect>): InkRegion[] {
  let blocks = lines.map((l) => ({ box: boxOf(l.pts), n: 1 }))
  for (let merged = true; merged; ) {
    merged = false
    const next: typeof blocks = []
    for (const b of blocks) {
      const hit = next.find((x) => gap(x.box, b.box) < 150)
      if (hit) {
        hit.box = union(hit.box, b.box)
        hit.n += b.n
        merged = true
      } else next.push({ ...b })
    }
    blocks = next
  }
  return blocks
    .sort((a, b) => b.n - a.n)
    .slice(0, 8)
    .map((b) => ({
      ...round(b.box),
      strokes: b.n,
      near: [...cards].filter(([, r]) => gap(r, b.box) < 80).map(([id]) => id),
    }))
}

/** 一块白板（或白板看法的文档）的手写摘要；没有手写也没有贴纸胶带返回 null */
export function inkSummary(s: BoardSummary, ink: string, decor: number, inkAt: number | null): InkSummary | null {
  const total = inkContent(ink).ink
  if (!total && !decor) return null
  const lines = inkLines(ink, cardRects(s))
  const all = lines.flatMap((l) => l.pts)
  return {
    strokes: total,
    decor,
    box: all.length ? round(boxOf(all)) : null,
    regions: regionsOf(lines, cardRects(s)),
    updated: inkAt ? new Date(inkAt - new Date(inkAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', ' ') : null,
  }
}

// ---------------------------------------------------------------- 缩略图

const MAX = 1200

function crcTable(): Uint32Array {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
}
const CRC = crcTable()
function crc(buf: Buffer): number {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const c = Buffer.alloc(4)
  c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}
function png(w: number, h: number, rgb: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const rows = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) rows.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]

/**
 * 缩略图（PNG）：卡片画成浅灰框，手写照颜色画（荧光笔淡一点）。长边最多 1200 像素、不放大，手写的字缩小了还认得出。
 * 没有手写返回 null（只有卡片的白板 AI 读字就够了）
 */
export function inkThumb(s: BoardSummary, ink: string): Buffer | null {
  const cards = cardRects(s)
  const lines = inkLines(ink, cards)
  if (!lines.length) return null
  let box = boxOf(lines.flatMap((l) => l.pts))
  for (const r of cards.values()) box = union(box, r)
  const pad = 24
  const k = Math.min(1, MAX / (Math.max(box.w, box.h) + pad * 2))
  const W = Math.max(1, Math.ceil((box.w + pad * 2) * k))
  const H = Math.max(1, Math.ceil((box.h + pad * 2) * k))
  const px = new Uint8Array(W * H * 3).fill(255)
  const X = (x: number) => (x - box.x + pad) * k
  const Y = (y: number) => (y - box.y + pad) * k
  const put = (x: number, y: number, [r, g, b]: [number, number, number], a: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return
    const i = (y * W + x) * 3
    px[i] = Math.round(px[i]! * (1 - a) + r * a)
    px[i + 1] = Math.round(px[i + 1]! * (1 - a) + g * a)
    px[i + 2] = Math.round(px[i + 2]! * (1 - a) + b * a)
  }
  for (const r of cards.values()) {
    const x0 = Math.round(X(r.x))
    const y0 = Math.round(Y(r.y))
    const x1 = Math.round(X(r.x + r.w))
    const y1 = Math.round(Y(r.y + r.h))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, x === x0 || x === x1 || y === y0 || y === y1 ? [170, 170, 170] : [238, 238, 238], 1)
  }
  for (const l of lines) {
    const rgb = hex(l.color)
    // 一笔先在一张小遮罩上画满（同一笔自己叠的地方不加深），再按不透明度叠到图上
    const mask = new Map<number, true>()
    const dot = (cx: number, cy: number, rad: number) => {
      for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++)
        for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) if (x >= 0 && y >= 0 && x < W && y < H && (x - cx) ** 2 + (y - cy) ** 2 <= rad * rad) mask.set(y * W + x, true)
    }
    for (let i = 0; i < l.pts.length; i++) {
      const a = l.pts[i]!
      const b = l.pts[Math.min(i + 1, l.pts.length - 1)]!
      const rad = Math.max(0.6, Math.min(4, a.w * k * 0.8))
      const steps = Math.max(1, Math.ceil(Math.hypot(X(b.x) - X(a.x), Y(b.y) - Y(a.y)) / 0.7))
      for (let s = 0; s <= steps; s++) dot(X(a.x + ((b.x - a.x) * s) / steps), Y(a.y + ((b.y - a.y) * s) / steps), rad)
    }
    for (const i of mask.keys()) put(i % W, Math.floor(i / W), rgb, l.alpha)
  }
  return png(W, H, px)
}
