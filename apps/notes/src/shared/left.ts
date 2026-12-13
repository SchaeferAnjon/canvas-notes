/**
 * 左栏怎么组织（2026-11-17 用户定，`左栏按维度组织`）：活动栏上「文件」按位置、「最近」按时间，
 * 分隔线下面是从文件里摘出来、单独占一格的文件夹：默认是整套顶级分类（2026-11-18 方向 A「活动栏平铺」，shared/categories.ts），
 * 任意文件夹右键「放到左边」也能摘上来，分类也能拿下来。
 * 摘了哪些、什么顺序，和每个文件夹的图标、颜色，存在库里的 .canvas-notes/左栏.json（跟着 Git 走）。
 * 「用预设的分类」能关（task-wniqx，设置 › 文件和附件 › 左栏）：关掉时活动栏只剩收件箱和自己放上去的几格，
 * 收起来的分类记在同一个文件里（「预设分类」: false、「收起的分类」），再打开放回去；文件夹和笔记一个不动。
 * 纯函数，主进程和界面都用。
 */
import { CATEGORY_NAMES, categoryOf, isCategory, isChildOf } from './categories'
import { INBOX } from './layout'

export const LEFT_FILE = '.canvas-notes/左栏.json'
/** 左栏.json 的版本：2 起摘上来的默认是整套分类；没有版本的老文件读的时候把整套分类补上来（分类排前面，自己摘的接在后面） */
export const LEFT_VERSION = 2

/** 没设过时摘在左边的：整套顶级分类 */
export const DEFAULT_LEFT: readonly string[] = CATEGORY_NAMES

/** 8 个低饱和色（`方块配色别太艳`）：树上的图标、首页的图标方块、活动栏（活动栏只用单色符号）都用它 */
export const FOLDER_COLORS = {
  sky: '#2e7fa3',
  green: '#3f8a6e',
  orange: '#b8743a',
  red: '#b5534f',
  purple: '#7b62a8',
  pink: '#b05a82',
  olive: '#8a7d2e',
  slate: '#5f7380',
} as const
export type FolderColor = keyof typeof FOLDER_COLORS
export const COLOR_NAMES: Record<FolderColor, string> = { sky: '天青', green: '绿', orange: '橙', red: '红', purple: '紫', pink: '粉', olive: '橄榄', slate: '石板' }

/** 图标弹层里先摆出来的 32 个 Codicons；上面的搜索框能搜整套 */
export const PICK_ICONS = [
  'folder', 'folder-library', 'inbox', 'edit', 'book', 'notebook', 'map', 'globe',
  'device-camera', 'heart', 'star-full', 'rocket', 'beaker', 'mortar-board', 'briefcase', 'home',
  'lightbulb', 'flame', 'coffee', 'tools', 'music', 'calendar', 'target', 'checklist',
  'compass', 'mail', 'organization', 'archive', 'quote', 'symbol-color', 'pinned', 'file-media',
] as const

export interface FolderLook {
  /** Codicon 的名字 */
  icon?: string
  color?: FolderColor
}

export interface LeftConfig {
  /** 摘到活动栏的文件夹，按顺序 */
  left: string[]
  /** 文件夹 → 自己设的图标和颜色 */
  looks: Record<string, FolderLook>
  /**
   * 「用预设的分类」关着时才有：关掉那一刻从活动栏收起来的分类（收件箱不收），再打开时放回去。
   * 没有这一项 = 开着（默认）
   */
  off?: string[]
}

/** 用不用预设的分类（关掉时分类当普通文件夹：活动栏不画、树里不分组、首页不写「分类」） */
export const presetsOn = (c: LeftConfig) => !c.off

/**
 * 开关「用预设的分类」：关掉时把活动栏上的分类（收件箱除外）收起来记着；打开时放回去（关着时自己放上去的分类不重复）。
 * 文件夹本身不动
 */
export function setPresets(c: LeftConfig, on: boolean): LeftConfig {
  if (on === presetsOn(c)) return c
  if (!on) return { ...c, left: c.left.filter((f) => !isCategory(f) || f === INBOX), off: c.left.filter((f) => isCategory(f) && f !== INBOX) }
  const { off = [], ...rest } = c
  return { ...rest, left: [...c.left, ...off.filter((f) => !c.left.includes(f))] }
}

/** 活动栏上画出来的几格（就是 left；关着预设时收起的分类已经不在里面） */
export const shownLeft = (c: LeftConfig) => c.left

/** 自己放上去的几格（不是分类的；设置里「放在左边的文件夹」数的就是它） */
export const ownLeft = (c: LeftConfig) => c.left.filter((f) => !isCategory(f))

export const defaultLeft = (): LeftConfig => ({ left: [...DEFAULT_LEFT], looks: {} })

/** 库里的文件夹路径：不能空、不能 .. 跳出去、不能是 . 开头的（.git、.canvas-notes） */
export function isFolderPath(p: unknown): p is string {
  return typeof p === 'string' && p.length > 0 && p.length < 400 && !p.startsWith('/') && !p.endsWith('/') && p.split('/').every((s) => s !== '' && s !== '..' && !s.startsWith('.'))
}

const isIcon = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length < 60
const isColor = (v: unknown): v is FolderColor => typeof v === 'string' && v in FOLDER_COLORS

/**
 * 读出来的可能被手改过、合并冲突过：不认识的丢掉；没有「左边」这一项是还没设过，用默认。
 * 没写版本的是分类出来以前的老文件：整套分类补上来排在前面，以前自己摘的别的文件夹接在后面
 */
export function normalizeLeft(raw: unknown): LeftConfig {
  if (!raw || typeof raw !== 'object') return defaultLeft()
  const r = raw as Record<string, unknown>
  let left: string[] = []
  if (Array.isArray(r['左边'])) for (const p of r['左边']) if (isFolderPath(p) && !left.includes(p) && left.length < 20) left.push(p)
  if (Array.isArray(r['左边']) && r['版本'] !== LEFT_VERSION) left = [...CATEGORY_NAMES, ...left.filter((f) => !isCategory(f))].slice(0, 20)
  const looks: Record<string, FolderLook> = {}
  const rl = r['图标'] && typeof r['图标'] === 'object' ? (r['图标'] as Record<string, unknown>) : {}
  for (const [k, v] of Object.entries(rl)) {
    if (!isFolderPath(k) || !v || typeof v !== 'object') continue
    const look: FolderLook = {}
    const lv = v as Record<string, unknown>
    if (isIcon(lv.icon)) look.icon = lv.icon
    if (isColor(lv.color)) look.color = lv.color
    if (look.icon || look.color) looks[k] = look
  }
  const out: LeftConfig = { left: Array.isArray(r['左边']) ? left : [...DEFAULT_LEFT], looks }
  if (r['预设分类'] === false) {
    const off = Array.isArray(r['收起的分类']) ? r['收起的分类'].filter((f): f is string => typeof f === 'string' && isCategory(f) && f !== INBOX) : []
    out.off = [...new Set(off)].filter((f) => !out.left.includes(f))
  }
  return out
}

/** 界面、主进程手里的一份（已经是新版的）：过一遍 normalize，不再补分类（拿下来的分类不会自己回来） */
export const cleanLeft = (c: Partial<LeftConfig>): LeftConfig => normalizeLeft(fileShape(c))

/** 文件里的样子（关着预设时多「预设分类」「收起的分类」两项；开着时不写，和以前的文件一样） */
const fileShape = (c: Partial<LeftConfig>) => ({ 版本: LEFT_VERSION, 左边: c.left ?? [], 图标: c.looks ?? {}, ...(c.off ? { 预设分类: false, 收起的分类: c.off } : {}) })

/** 写进文件的样子：中文键、两格缩进、最后一个换行 */
export function leftJson(c: LeftConfig): string {
  return JSON.stringify(fileShape(cleanLeft(c)), null, 2) + '\n'
}

export const sameAsDefault = (c: LeftConfig) => leftJson(c) === leftJson(defaultLeft())

/** 放到左边：before 给了就放在它前面（从树里拖到活动栏的第几格），没给或是 null 放最后 */
export function putLeft(c: LeftConfig, folder: string, before: string | null = null): LeftConfig {
  if (c.left.includes(folder)) return c
  const i = before === null ? -1 : c.left.indexOf(before)
  return { ...c, left: i < 0 ? [...c.left, folder] : [...c.left.slice(0, i), folder, ...c.left.slice(i)], off: c.off?.filter((f) => f !== folder) }
}
export const takeLeft = (c: LeftConfig, folder: string): LeftConfig => ({ ...c, left: c.left.filter((f) => f !== folder) })

/** 上移（-1）、下移（+1）；到头了不动 */
/**
 * 活动栏上一格在哪一段：分类按分类表的组（收件箱 | 读进来的 | 自己写的），自己摘的文件夹一段（categories.ts 的 groupLeft 就这样分段画）。
 * 上移、下移、拖着排都只在自己那一段里挪：跨段挪了，画出来还在原来那段，看着像没动
 */
const segOf = (c: LeftConfig, f: string): string | null => (f === INBOX || (presetsOn(c) && isCategory(f)) ? categoryOf(f)!.group : null)

export function moveLeft(c: LeftConfig, folder: string, by: -1 | 1): LeftConfig {
  const i = c.left.indexOf(folder)
  if (i < 0) return c
  let j = i + by
  while (j >= 0 && j < c.left.length && segOf(c, c.left[j]!) !== segOf(c, folder)) j += by
  if (j < 0 || j >= c.left.length) return c
  const left = [...c.left]
  ;[left[i], left[j]] = [left[j]!, left[i]!]
  return { ...c, left }
}

/** 拖着排：把 folder 放到 before 前面（before 是 null 放最后）；before 在别的段里不挪 */
export function dropLeft(c: LeftConfig, folder: string, before: string | null): LeftConfig {
  if (!c.left.includes(folder) || folder === before) return c
  if (before !== null && segOf(c, before) !== segOf(c, folder)) return c
  const rest = c.left.filter((f) => f !== folder)
  const i = before === null ? rest.length : rest.indexOf(before)
  return i < 0 ? c : { ...c, left: [...rest.slice(0, i), folder, ...rest.slice(i)] }
}

/** 换图标和颜色；look 是 null =「恢复默认」 */
export function setLook(c: LeftConfig, folder: string, look: FolderLook | null): LeftConfig {
  const { [folder]: _old, ...rest } = c.looks
  return { ...c, looks: look && (look.icon || look.color) ? { ...rest, [folder]: look } : rest }
}

/**
 * 界面交给主进程的是「做了哪个操作」，不是整份设置（task-98vlt）：主进程在左栏.json 的写队里对盘上现在的内容照做，
 * 同一时刻 AI 改名、挪走文件夹换了路径，两边的改动都留下。撤销也是一个操作（放回去、拿下来、反过来的开关）。
 * - put：添加到图标栏、从树里拖到活动栏（before：放到那一格前面，null 放最后）
 * - take：从图标栏移除；off：「添加到图标栏」的撤销，那一格原来是关着预设时收起的分类，拿下来以后记回收起的那一串里（off.before 那一项前面，null 放最后）
 * - move：上移（-1）、下移（+1）
 * - drop：活动栏上拖着排
 * - look：换图标和颜色。patch 里给了的才换（color 是 null 去掉颜色）；shown 是这个文件夹还没自己设过时界面上画的图标，
 *   第一次换颜色时照它把图标记下来（首页里选过的老图标主进程不知道）。look 是 null =「恢复默认」
 * - presets：用不用预设的分类
 */
export type LeftOp =
  | { op: 'put'; folder: string; before: string | null }
  | { op: 'take'; folder: string; off?: { before: string | null } }
  | { op: 'move'; folder: string; by: -1 | 1 }
  | { op: 'drop'; folder: string; before: string | null }
  | { op: 'look'; folder: string; look: { icon?: string; color?: FolderColor | null } | null; shown?: string }
  | { op: 'presets'; on: boolean }

/** 照做一个操作；没变时返回原来那一份 */
export function applyLeft(c: LeftConfig, o: LeftOp): LeftConfig {
  switch (o.op) {
    case 'put':
      return putLeft(c, o.folder, o.before)
    case 'take': {
      if (!c.left.includes(o.folder)) return c
      const next = takeLeft(c, o.folder)
      if (!o.off || !c.off || c.off.includes(o.folder)) return next
      const i = o.off.before === null ? -1 : c.off.indexOf(o.off.before)
      return { ...next, off: i < 0 ? [...c.off, o.folder] : [...c.off.slice(0, i), o.folder, ...c.off.slice(i)] }
    }
    case 'move':
      return moveLeft(c, o.folder, o.by)
    case 'drop':
      return dropLeft(c, o.folder, o.before)
    case 'look': {
      if (!o.look) return c.looks[o.folder] ? setLook(c, o.folder, null) : c
      const own = c.looks[o.folder]
      const base: FolderLook = own ? { ...own } : o.shown ? { icon: o.shown } : {}
      if (o.look.icon !== undefined) base.icon = o.look.icon
      if (o.look.color === null) delete base.color
      else if (o.look.color !== undefined) base.color = o.look.color
      return setLook(c, o.folder, base)
    }
    case 'presets':
      return setPresets(c, o.on)
  }
}

/** 从界面来的操作先查一遍（进程边界）：不认识的、路径不对的给 null */
export function parseLeftOp(raw: unknown): LeftOp | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const before = r.before === null || r.before === undefined ? null : isFolderPath(r.before) ? r.before : undefined
  if (r.op === 'presets') return typeof r.on === 'boolean' ? { op: 'presets', on: r.on } : null
  if (!isFolderPath(r.folder)) return null
  const folder = r.folder
  switch (r.op) {
    case 'put':
    case 'drop':
      return before === undefined ? null : { op: r.op, folder, before }
    case 'take':
      if (r.off === undefined) return { op: 'take', folder }
      const ob = r.off && typeof r.off === 'object' ? (r.off as Record<string, unknown>).before : undefined
      return ob === null || isFolderPath(ob) ? { op: 'take', folder, off: { before: ob } } : null
    case 'move':
      return r.by === -1 || r.by === 1 ? { op: 'move', folder, by: r.by } : null
    case 'look': {
      const shown = isIcon(r.shown) ? { shown: r.shown } : {}
      if (r.look === null) return { op: 'look', folder, look: null }
      if (!r.look || typeof r.look !== 'object') return null
      const l = r.look as Record<string, unknown>
      const look: { icon?: string; color?: FolderColor | null } = {}
      if (l.icon !== undefined) {
        if (!isIcon(l.icon)) return null
        look.icon = l.icon
      }
      if (l.color !== undefined) {
        if (l.color !== null && !isColor(l.color)) return null
        look.color = l.color
      }
      return { op: 'look', folder, look, ...shown }
    }
  }
  return null
}

/** 文件夹改名、挪走（map 给新路径）、删掉（map 给 null）：左边和图标跟着换；不相干的 map 给 undefined */
export function remapLeft(c: LeftConfig, map: (p: string) => string | null | undefined): LeftConfig {
  const to = (p: string) => {
    const m = map(p)
    return m === undefined ? p : m
  }
  const left = c.left.flatMap((p) => {
    const t = to(p)
    return t ? [t] : []
  })
  const looks: Record<string, FolderLook> = {}
  for (const [k, v] of Object.entries(c.looks)) {
    const t = to(k)
    if (t) looks[t] = v
  }
  return { ...c, left: [...new Set(left)], looks }
}

/** 没自己设过时的图标：分类用它自己的（收件箱、书架、书…），每门课是书架，别的普通文件夹 */
export function defaultIcon(folder: string): string {
  const cat = categoryOf(folder)
  if (cat) return cat.icon
  if (isChildOf(folder, '课程')) return 'folder-library'
  // 阅读里一本书一个文件夹：书的符号（小样 2026-11-18 分类与入口）
  if (isChildOf(folder, '阅读')) return 'book'
  return 'folder'
}

/** 没自己设过时的颜色：分类有自己的颜色，每门课跟「课程」一样天青、每本书跟「阅读」一样绿，别的不染 */
export function defaultColor(folder: string): FolderColor | null {
  const cat = categoryOf(folder)
  if (cat) return cat.color
  if (isChildOf(folder, '课程')) return 'sky'
  if (isChildOf(folder, '阅读')) return 'green'
  return null
}

/**
 * 关着预设时分类当普通文件夹：没自己设过的是普通文件夹的图标、不染色，课程、阅读下面每门课、每本书也是（原型 proto-pin-folder.html）；
 * 收件箱照旧是收件箱的符号（它一直在，和图标栏那一格一样）
 */
export const lookOf = (c: LeftConfig, folder: string): { icon: string; color: string | null } => {
  const l = c.looks[folder]
  const plain = !presetsOn(c) && (isCategory(folder) || isChildOf(folder, '课程') || isChildOf(folder, '阅读'))
  if (plain && folder === INBOX && !l) return { icon: 'inbox', color: null }
  const color = l?.color ?? (plain ? null : defaultColor(folder))
  return { icon: l?.icon ?? (plain ? 'folder' : defaultIcon(folder)), color: color ? FOLDER_COLORS[color] : null }
}

// ---------- 文件夹置顶：和笔记的置顶同一个 .canvas-notes/置顶.json，文件夹写成「写作/」 ----------

export const folderPinKey = (folder: string) => folder + '/'
export const isFolderPin = (p: string) => p.endsWith('/')
