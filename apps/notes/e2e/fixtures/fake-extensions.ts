/**
 * 编的 Chrome 插件（task-hvl0d「从 Chrome 导入」先勾选的测试和交付页截图用）：manifest 各不相同，估出来资源占用低 / 中 / 高、能用 / 部分能用都有，
 * 名字和图标都是编的。每个都有后台（service worker），注入网页的会在 <html> 上记一个 data-cn-ext-<key>="1"（测「关掉后网页里没注入」）。
 */
import { deflateSync } from 'node:zlib'
import { installExtension } from '../fake-chrome-data'

export interface FakeExt {
  /** 测试里认它用的短名（也是 data-cn-ext-<key>） */
  key: string
  name: string
  /** 图标底色 */
  rgb: [number, number, number]
  /** 图标上的白色图形 */
  glyph: Glyph
  manifest: Record<string, unknown>
  /** 估出来的 */
  weight: 'low' | 'mid' | 'high'
  /** 拦截规则条数（静态规则集，开着） */
  rules?: number
  /** Chrome 里关着 */
  disabled?: boolean
}

type Glyph = 'dot' | 'ring' | 'bars' | 'square' | 'plus' | 'stripe'

const ALL = ['<all_urls>']
const inject = (matches: string[], more: Record<string, unknown> = {}) => ({ content_scripts: [{ matches, js: ['content.js'], ...more }] })

/** 测试主要用的四个：低（能用）、中、高、低但部分能用 */
export const WORDS: FakeExt = { key: 'words', name: '单词卡片', rgb: [52, 120, 246], glyph: 'square', weight: 'low', manifest: { permissions: ['storage', 'contextMenus'], ...inject(['https://words.example.com/*']) } }
export const HIGHLIGHT: FakeExt = { key: 'hl', name: '页面高亮', rgb: [242, 169, 0], glyph: 'stripe', weight: 'mid', manifest: { permissions: ['storage', 'offscreen', 'alarms'], ...inject(ALL) } }
export const BLOCKER: FakeExt = {
  key: 'block',
  name: '广告拦截器',
  rgb: [214, 48, 49],
  glyph: 'ring',
  weight: 'high',
  rules: 12000,
  manifest: { permissions: ['storage', 'webRequest', 'declarativeNetRequest'], host_permissions: ALL, ...inject(ALL, { all_frames: true, run_at: 'document_start' }) },
}
export const PROXY: FakeExt = { key: 'proxy', name: '代理切换', rgb: [108, 92, 231], glyph: 'plus', weight: 'low', manifest: { permissions: ['proxy', 'storage'] } }

/** 交付页那张 20 个的清单：上面四个加 16 个 */
export const TWENTY: FakeExt[] = [
  WORDS,
  HIGHLIGHT,
  BLOCKER,
  PROXY,
  { key: 'qr', name: '二维码生成器', rgb: [45, 52, 54], glyph: 'square', weight: 'low', manifest: { permissions: ['activeTab'] } },
  { key: 'pomo', name: '番茄钟', rgb: [225, 112, 85], glyph: 'dot', weight: 'low', manifest: { permissions: ['alarms', 'notifications', 'storage'] } },
  { key: 'shot', name: '网页截图', rgb: [0, 184, 148], glyph: 'square', weight: 'low', manifest: { permissions: ['activeTab', 'scripting', 'downloads'] } },
  { key: 'picker', name: '颜色吸管', rgb: [253, 121, 168], glyph: 'dot', weight: 'low', manifest: { permissions: ['activeTab'] } },
  { key: 'memo', name: '快速笔记', rgb: [253, 203, 110], glyph: 'bars', weight: 'low', manifest: { permissions: ['storage', 'contextMenus'] } },
  { key: 'dark', name: '暗色模式', rgb: [30, 39, 46], glyph: 'ring', weight: 'low', manifest: { permissions: ['storage'], content_scripts: [{ matches: ALL, css: ['dark.css'], run_at: 'document_start' }] } },
  { key: 'count', name: '字数统计', rgb: [9, 132, 227], glyph: 'bars', weight: 'low', manifest: { permissions: ['webNavigation'], ...inject(ALL) } },
  { key: 'dict', name: '划词词典', rgb: [0, 206, 201], glyph: 'plus', weight: 'mid', manifest: { permissions: ['storage', 'offscreen', 'alarms'], ...inject(['http://*/*', 'https://*/*']) } },
  { key: 'speed', name: '视频倍速', rgb: [162, 155, 254], glyph: 'stripe', weight: 'low', manifest: { permissions: ['storage', 'webNavigation'], ...inject(ALL, { all_frames: true, run_at: 'document_start' }) } },
  {
    key: 'trans',
    name: '网页翻译助手',
    rgb: [116, 185, 255],
    glyph: 'square',
    weight: 'high',
    manifest: { permissions: ['storage', 'webRequest', 'offscreen', 'alarms'], host_permissions: ALL, ...inject(ALL, { all_frames: true }) },
  },
  { key: 'pass', name: '密码填充', rgb: [99, 110, 114], glyph: 'dot', weight: 'low', manifest: { permissions: ['storage', 'webNavigation'], ...inject(['*://*/*'], { all_frames: true }) } },
  { key: 'read', name: '朗读助手', rgb: [255, 118, 117], glyph: 'bars', weight: 'low', manifest: { permissions: ['tts', 'activeTab'] } },
  { key: 'sync', name: '账户同步', rgb: [85, 239, 196], glyph: 'ring', weight: 'low', manifest: { permissions: ['identity', 'storage'] } },
  { key: 'tabs', name: '标签页分组', rgb: [129, 236, 236], glyph: 'square', weight: 'low', disabled: true, manifest: { permissions: ['tabGroups', 'tabs'] } },
  { key: 'list', name: '阅读清单', rgb: [250, 177, 160], glyph: 'bars', weight: 'low', manifest: { permissions: ['storage', 'contextMenus'] } },
  { key: 'bm', name: '书签搜索', rgb: [223, 230, 233], glyph: 'plus', weight: 'low', manifest: { permissions: ['bookmarks'] } },
]

/** 装进假 Chrome 用户（Extensions/<id>/<版本>_0），返回 key → 插件 id；Chrome 里关着的写进 Preferences 由调用的地方做（disabledIds 返回） */
export function installFakes(profileDir: string, exts: FakeExt[]): { ids: Record<string, string>; disabledIds: string[] } {
  const ids: Record<string, string> = {}
  const disabledIds: string[] = []
  for (const e of exts) {
    const files: Record<string, string | Buffer> = {
      'bg.js': `self.addEventListener('install', () => self.skipWaiting()); chrome.runtime.onInstalled.addListener(() => {});`,
      'content.js': `document.documentElement.setAttribute('data-cn-ext-${e.key}', '1')`,
      'dark.css': 'html { color-scheme: dark }',
      'icons/32.png': iconPng(32, e.rgb, e.glyph),
      'icons/128.png': iconPng(128, e.rgb, e.glyph),
    }
    if (e.rules) files['rules.json'] = JSON.stringify(Array.from({ length: e.rules }, (_, i) => ({ id: i + 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: `||ads${i}.example.net^` } })))
    const id = installExtension(
      profileDir,
      {
        name: e.name,
        description: `${e.name}（测试用的编的插件）`,
        background: { service_worker: 'bg.js' },
        icons: { 32: 'icons/32.png', 128: 'icons/128.png' },
        action: { default_title: e.name, default_icon: { 32: 'icons/32.png' } },
        ...(e.rules ? { declarative_net_request: { rule_resources: [{ id: 'main', enabled: true, path: 'rules.json' }] } } : {}),
        ...e.manifest,
      },
      files,
    )
    ids[e.key] = id
    if (e.disabled) disabledIds.push(id)
  }
  return { ids, disabledIds }
}

// ---------- 图标：圆角方块底色 + 白色图形，带透明的圆角（RGBA PNG）

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (b: Buffer) => {
  let c = 0xffffffff
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const c = Buffer.alloc(4)
  c.writeUInt32BE(crc(td))
  return Buffer.concat([len, td, c])
}

export function iconPng(size: number, rgb: [number, number, number], glyph: Glyph): Buffer {
  const r = size * 0.22
  const rows: Buffer[] = []
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4)
    for (let x = 0; x < size; x++) {
      const cx = x + 0.5
      const cy = y + 0.5
      // 圆角：离最近的角心多远
      const dx = Math.max(r - cx, 0, cx - (size - r))
      const dy = Math.max(r - cy, 0, cy - (size - r))
      const inBox = Math.hypot(dx, dy) <= r
      const u = cx / size - 0.5
      const v = cy / size - 0.5
      const d = Math.hypot(u, v)
      const white =
        glyph === 'dot'
          ? d < 0.2
          : glyph === 'ring'
            ? d < 0.26 && d > 0.15
            : glyph === 'bars'
              ? Math.abs(v) < 0.24 && [-0.18, 0, 0.18].some((b) => Math.abs(u - b) < 0.055) && v > -0.24 + (u + 0.18) * 0.6
              : glyph === 'square'
                ? Math.abs(u) < 0.18 && Math.abs(v) < 0.18
                : glyph === 'plus'
                  ? (Math.abs(u) < 0.06 && Math.abs(v) < 0.24) || (Math.abs(v) < 0.06 && Math.abs(u) < 0.24)
                  : Math.abs(v - u * 0.5) < 0.08 && Math.abs(u) < 0.26
      const o = 1 + x * 4
      if (inBox) {
        const [cr, cg, cb] = white ? [255, 255, 255] : rgb
        row[o] = cr
        row[o + 1] = cg
        row[o + 2] = cb
        row[o + 3] = 255
      }
    }
    rows.push(row)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}
