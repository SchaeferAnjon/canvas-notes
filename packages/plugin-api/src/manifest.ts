/**
 * 插件清单里画布笔记自己那一节（manifest.json 的 canvas_notes），读、检查、算默认位置和装插件时那一张要列的几行。
 *
 * 插件就是一个 Chrome 插件文件夹（Manifest V3）；Chrome 标准的字段照 Chrome 写，画布笔记的都在 canvas_notes 里。
 * 这个文件不碰 Electron、不碰 Node，软件主进程、界面、单元测试、插件作者的检查脚本都用同一份。
 */
import { readPlaces } from './places'

/** 能动画布笔记的几项能力（两档：装的时候同意一次；notes.edit 在用的那一刻再问） */
export type CanvasPermission = 'notes.active' | 'notes.read' | 'notes.write' | 'ai' | 'notes.edit'

/** 只给画布笔记自带插件的权力（别人的插件写了装不上） */
export type Privilege = 'net.block' | 'web.intercept' | 'ai.cli'

/** 插件作用在哪：网页、笔记和整个软件、两样都有。软件照它给默认位置（网页 → 网页栏，笔记和软件 → 顶栏，两样都有 → 两处各一颗） */
export type ActsOn = 'web' | 'app' | 'both'

/** 在哪运行：单独运行（默认，后台和网页各自一个进程，只能经接口办事），或在软件里运行（受信任的插件） */
export type RunMode = 'isolated' | 'in-app'

export interface PermissionInfo {
  id: CanvasPermission
  /** install：装的时候列出来、同意一次；use：每次用的那一刻问 */
  when: 'install' | 'use'
  /** 装插件时那一张里的一行（中文原句，界面按语言翻） */
  label: string
}

/** 顺序就是装插件时那一张里列的顺序 */
export const PERMISSIONS: readonly PermissionInfo[] = [
  { id: 'notes.active', when: 'install', label: '读你正在看的这一篇' },
  { id: 'notes.read', when: 'install', label: '读你库里所有笔记' },
  { id: 'notes.write', when: 'install', label: '新建笔记、往笔记末尾添加' },
  { id: 'ai', when: 'install', label: '用你的 AI 额度' },
  { id: 'notes.edit', when: 'use', label: '改写、删除笔记' },
]

export const PRIVILEGES: readonly Privilege[] = ['net.block', 'web.intercept', 'ai.cli']

const PERMISSION_IDS = new Set<string>(PERMISSIONS.map((p) => p.id))

export interface ToolbarItem {
  id: string
  title: string
  /** 点了弹出的小窗（插件文件夹里的网页） */
  popup?: string
  /** 点了直接跑这条命令（不弹小窗） */
  command?: string
}

export interface CommandItem {
  id: string
  title: string
  /** 默认快捷键，写法 Alt+Cmd+L（用户能在设置 › 快捷键里改） */
  keys?: string
}

export interface ViewItem {
  id: string
  title: string
  page: string
  where: ('right' | 'center' | 'float' | 'left')[]
}

export interface StatusBarItem {
  id: string
  align: 'left' | 'right'
}

export type SettingType = 'toggle' | 'select' | 'text' | 'number'

export interface SettingItem {
  key: string
  type: SettingType
  title: string
  options?: string[]
  default: string | number | boolean
}

export interface Contributes {
  toolbar: ToolbarItem[]
  commands: CommandItem[]
  views: ViewItem[]
  statusBar: StatusBarItem[]
}

/** 读好、查过的插件说明（软件各处只用这一份，不再回头读 manifest.json） */
export interface PluginSpec {
  name: string
  version: string
  description: string
  actsOn: ActsOn
  run: RunMode
  /** 装的时候同意的 */
  permissions: CanvasPermission[]
  /** 用的时候再问的 */
  optionalPermissions: CanvasPermission[]
  privileges: Privilege[]
  contributes: Contributes
  settings: SettingItem[]
  minAppVersion: string | null
  /** 在软件里运行的插件：主进程那半（Node.js）、软件窗口那半，插件文件夹里的相对路径 */
  main: string | null
  app: string | null
  /** 有 Chrome 标准的网页栏按钮（action） */
  hasAction: boolean
}

export type ReadResult = { ok: true; spec: PluginSpec; warnings: string[] } | { ok: false; errors: string[] }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): x is string => typeof x === 'string' && x.trim() !== ''
/** 插件文件夹里的相对路径：不能出这个文件夹 */
const insidePath = (p: string) => !p.startsWith('/') && !p.split(/[\\/]/).includes('..') && !/^[a-z]+:/i.test(p)
const ID_RE = /^[a-z0-9][a-z0-9_-]*$/i

/** 0.5.21 这样的版本号比大小（多出来的段当 0） */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0)
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

/**
 * 读 manifest.json（已经 JSON.parse 过的）。opts.builtin：画布笔记自带的插件（只有它能写 privileged）；opts.appVersion：现在软件的版本。
 * 只动网页的普通 Chrome 插件（没有 canvas_notes）也读得出来：作用在网页、单独运行、什么能力都不要。
 */
export function readManifest(raw: unknown, opts: { builtin?: boolean; appVersion?: string } = {}): ReadResult {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isObj(raw)) return { ok: false, errors: ['manifest.json 不是一个对象'] }
  if (raw.manifest_version !== 3) errors.push('manifest_version 要写 3')
  if (!str(raw.name)) errors.push('缺 name')
  if (!str(raw.version)) errors.push('缺 version')
  const cn = raw.canvas_notes
  if (cn !== undefined && !isObj(cn)) errors.push('canvas_notes 要是一个对象')
  const c = isObj(cn) ? cn : {}

  const listOf = (key: string): unknown[] => {
    const v = c[key]
    if (v === undefined) return []
    if (!Array.isArray(v)) {
      errors.push(`canvas_notes.${key} 要是数组`)
      return []
    }
    return v
  }

  const permissions: CanvasPermission[] = []
  for (const p of listOf('permissions')) {
    if (typeof p !== 'string' || !PERMISSION_IDS.has(p)) errors.push(`不认识的能力：${String(p)}`)
    else if (p === 'notes.edit') errors.push('notes.edit 要写在 optional_permissions 里：改写、删除笔记每次用的时候问')
    else if (!permissions.includes(p as CanvasPermission)) permissions.push(p as CanvasPermission)
  }
  const optionalPermissions: CanvasPermission[] = []
  for (const p of listOf('optional_permissions')) {
    if (typeof p !== 'string' || !PERMISSION_IDS.has(p)) errors.push(`不认识的能力：${String(p)}`)
    else if (!optionalPermissions.includes(p as CanvasPermission) && !permissions.includes(p as CanvasPermission)) optionalPermissions.push(p as CanvasPermission)
  }
  const privileges: Privilege[] = []
  for (const p of listOf('privileged')) {
    if (typeof p !== 'string' || !(PRIVILEGES as readonly string[]).includes(p)) errors.push(`不认识的权力：${String(p)}`)
    else if (!opts.builtin) errors.push(`${p} 只给画布笔记自带的插件`)
    else privileges.push(p as Privilege)
  }

  let run: RunMode = 'isolated'
  if (c.run !== undefined) {
    if (c.run === 'in-app') run = 'in-app'
    else if (c.run !== 'isolated') errors.push('run 只能写 "in-app" 或不写')
  }
  if (privileges.length && run !== 'in-app') errors.push('要 privileged 的插件得在画布笔记里运行（run: "in-app"）')

  const entry = (key: 'main' | 'app'): string | null => {
    const v = c[key]
    if (v === undefined) return null
    if (!str(v) || !insidePath(v)) {
      errors.push(`canvas_notes.${key} 要是插件文件夹里的相对路径`)
      return null
    }
    if (run !== 'in-app') errors.push(`canvas_notes.${key} 只有在画布笔记里运行的插件（run: "in-app"）才有`)
    return v
  }
  const main = entry('main')
  const app = entry('app')

  const contributes: Contributes = { toolbar: [], commands: [], views: [], statusBar: [], menus: [], selection: [] }
  const ct = c.contributes
  if (ct !== undefined && !isObj(ct)) errors.push('canvas_notes.contributes 要是一个对象')
  const cto = isObj(ct) ? ct : {}
  const KNOWN = ['toolbar', 'commands', 'views', 'statusBar', 'menus', 'selection']
  for (const k of Object.keys(cto)) if (!KNOWN.includes(k)) warnings.push(`contributes.${k} 这一版还不认，先不出现`)
  const items = (key: string): Record<string, unknown>[] => {
    const v = cto[key]
    if (v === undefined) return []
    if (!Array.isArray(v) || !v.every(isObj)) {
      errors.push(`contributes.${key} 要是对象的数组`)
      return []
    }
    return v
  }
  const seen = new Set<string>()
  const idOk = (where: string, id: unknown): id is string => {
    if (!str(id) || !ID_RE.test(id)) {
      errors.push(`${where} 的 id 只能用字母、数字、- 和 _`)
      return false
    }
    if (seen.has(`${where}:${id}`)) {
      errors.push(`${where} 里 id「${id}」重复了`)
      return false
    }
    seen.add(`${where}:${id}`)
    return true
  }
  const page = (where: string, p: unknown): string | undefined => {
    if (p === undefined) return undefined
    if (!str(p) || !insidePath(p)) errors.push(`${where} 要是插件文件夹里的网页`)
    else return p
    return undefined
  }
  for (const t of items('commands')) {
    if (!idOk('commands', t.id)) continue
    if (!str(t.title)) errors.push(`命令 ${t.id} 缺 title`)
    if (t.keys !== undefined && !str(t.keys)) errors.push(`命令 ${t.id} 的 keys 要是字符串`)
    contributes.commands.push({ id: t.id, title: String(t.title ?? ''), ...(str(t.keys) ? { keys: t.keys } : {}) })
  }
  for (const t of items('toolbar')) {
    if (!idOk('toolbar', t.id)) continue
    if (!str(t.title)) errors.push(`顶栏图标 ${t.id} 缺 title`)
    const popup = page(`顶栏图标 ${t.id} 的 popup`, t.popup)
    const command = str(t.command) ? t.command : undefined
    if (command && !contributes.commands.some((x) => x.id === command)) errors.push(`顶栏图标 ${t.id} 的 command「${command}」在 contributes.commands 里没有`)
    if (!popup && !command) errors.push(`顶栏图标 ${t.id} 要有 popup 或 command`)
    contributes.toolbar.push({ id: t.id, title: String(t.title ?? ''), ...(popup ? { popup } : {}), ...(command ? { command } : {}) })
  }
  for (const t of items('views')) {
    if (!idOk('views', t.id)) continue
    const p = page(`面板 ${t.id} 的 page`, t.page)
    const where = Array.isArray(t.where) ? t.where.filter((w): w is ViewItem['where'][number] => ['right', 'center', 'float', 'left'].includes(w as string)) : ['right' as const]
    if (!p) errors.push(`面板 ${t.id} 缺 page`)
    contributes.views.push({ id: t.id, title: String(t.title ?? ''), page: p ?? '', where: where.length ? where : ['right'] })
  }
  for (const t of items('statusBar')) {
    if (!idOk('statusBar', t.id)) continue
    contributes.statusBar.push({ id: t.id, align: t.align === 'left' ? 'left' : 'right' })
  }
  readPlaces(cto, errors, { contributes })

  const settings: SettingItem[] = []
  for (const s of listOf('settings')) {
    if (!isObj(s) || !str(s.key) || !ID_RE.test(s.key)) {
      errors.push('settings 里每一项要有 key（字母、数字、- 和 _）')
      continue
    }
    const type = s.type as SettingType
    if (!['toggle', 'select', 'text', 'number'].includes(type)) {
      errors.push(`设置 ${s.key} 的 type 只能是 toggle、select、text、number`)
      continue
    }
    const options = Array.isArray(s.options) ? s.options.filter(str) : undefined
    if (type === 'select' && !options?.length) errors.push(`设置 ${s.key} 是 select，要有 options`)
    const fallback = type === 'toggle' ? false : type === 'number' ? 0 : type === 'select' ? (options?.[0] ?? '') : ''
    const d = s.default
    const okDefault = type === 'toggle' ? typeof d === 'boolean' : type === 'number' ? typeof d === 'number' : typeof d === 'string' && (type !== 'select' || !!options?.includes(d))
    if (d !== undefined && !okDefault) errors.push(`设置 ${s.key} 的 default 和 type 对不上`)
    if (settings.some((x) => x.key === s.key)) errors.push(`设置 ${s.key} 重复了`)
    settings.push({ key: s.key, type, title: String(s.title ?? s.key), ...(options ? { options } : {}), default: d !== undefined && okDefault ? (d as SettingItem['default']) : fallback })
  }

  let minAppVersion: string | null = null
  if (c.min_app_version !== undefined) {
    if (!str(c.min_app_version) || !/^\d+(\.\d+)*$/.test(c.min_app_version)) errors.push('min_app_version 写成 0.6.0 这样')
    else {
      minAppVersion = c.min_app_version
      if (opts.appVersion && compareVersions(opts.appVersion, minAppVersion) < 0) errors.push(`要画布笔记 ${minAppVersion} 以上，现在是 ${opts.appVersion}`)
    }
  }
  if (c.platforms !== undefined && (!Array.isArray(c.platforms) || !c.platforms.includes('mac'))) errors.push('这个插件没写能在 Mac 上用（platforms）')

  const hasAction = isObj(raw.action)
  let actsOn: ActsOn
  if (c.acts_on === undefined) {
    // 没写：有网页栏按钮算作用在网页，有顶栏图标算作用在笔记和软件，两样都有算两样
    const web = hasAction || !isObj(cn)
    const appSide = contributes.toolbar.length > 0
    actsOn = web && appSide ? 'both' : appSide ? 'app' : web ? 'web' : 'app'
  } else if (c.acts_on === 'web' || c.acts_on === 'app' || c.acts_on === 'both') actsOn = c.acts_on
  else {
    errors.push('acts_on 只能是 "web"、"app"、"both"')
    actsOn = 'app'
  }
  if ((actsOn === 'app' || actsOn === 'both') && !contributes.toolbar.length && run === 'isolated' && isObj(cn)) warnings.push('作用在笔记和整个画布笔记上，但没有 contributes.toolbar：顶栏不会出现图标')
  if ((actsOn === 'web' || actsOn === 'both') && !hasAction && run === 'isolated') warnings.push('作用在网页上，但没有 action：网页栏不会出现图标')

  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    warnings,
    spec: {
      name: String(raw.name),
      version: String(raw.version),
      description: typeof raw.description === 'string' ? raw.description : '',
      actsOn,
      run,
      permissions,
      optionalPermissions,
      privileges,
      contributes,
      settings,
      minAppVersion,
      main,
      app,
      hasAction,
    },
  }
}

/** 照清单给的默认位置（分工 A）。用户改过的位置另存，不和这个混在一起（软件读的时候：用户的选择优先，没有才用这个） */
export function defaultPlacement(spec: Pick<PluginSpec, 'actsOn'>): { webBar: boolean; toolbar: boolean } {
  return { webBar: spec.actsOn !== 'app', toolbar: spec.actsOn !== 'web' }
}

/**
 * 装插件时那一张「能动画布笔记」那一组要列的几行（use 的那一行带「使用时询问」）；什么都不要是 null（画成「不动画布笔记」）。
 * 在顶栏放图标、加命令这些不列（设计页「两组能力」表下面那句）
 */
export function canvasLines(spec: Pick<PluginSpec, 'permissions' | 'optionalPermissions'>): { label: string; atUse: boolean }[] | null {
  const lines = PERMISSIONS.filter((p) => spec.permissions.includes(p.id) || spec.optionalPermissions.includes(p.id)).map((p) => ({ label: p.label, atUse: p.when === 'use' }))
  return lines.length ? lines : null
}

/** 这一项能力现在给了没有：装的时候同意的那几项一直有；notes.edit 只在用的那一刻问过、答了允许的那一次有 */
export function declares(spec: Pick<PluginSpec, 'permissions' | 'optionalPermissions'>, p: CanvasPermission): 'install' | 'use' | null {
  if (spec.permissions.includes(p)) return 'install'
  if (spec.optionalPermissions.includes(p)) return 'use'
  return null
}
