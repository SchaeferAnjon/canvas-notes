/**
 * ⌘K 的自定义存在库里的 .canvas-notes/命令.json（跟着 Git 走；DESIGN.v3 3.3）。
 * 还有快捷键（命令表 shared/cmd-table.ts，task-spsmf）：网页、视频有焦点时按键先到主进程（before-input-event），界面把要接的组合键交过来，
 * 这里认出来转给界面（app:key「combo:⌥⌘S」）；菜单栏上每一项显示的键跟着换；网页里自己的脚本（双语翻译、剪下选中的一段）认的键推给每个网页。
 */
import { ipcMain, webContents } from 'electron'
import { readFile } from 'node:fs/promises'
import { type CmdConfig, commandsJson, COMMANDS_FILE, normalizeCommands, sameAsDefault } from '../shared/commands'
import { comboOf, isCombo, type KeyLike, RESERVED } from '../shared/cmd-keys'
import { isRebindable, KEYMAP, keyDef } from '../shared/cmd-table'
import type { Vault } from './vault'
import { writeQueued } from '@cn/atomic'

export async function readCommands(vault: Vault): Promise<CmdConfig> {
  try {
    return normalizeCommands(JSON.parse(await readFile(vault.abs(COMMANDS_FILE), 'utf8')))
  } catch (e) {
    // 没有文件是还没改过；文件坏了（手改错、合并冲突）当没改过，不挡着 ⌘K
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return normalizeCommands(null)
    throw e
  }
}

/** 界面交来的整份（先过一遍 normalize 再写）；和盘上一样不写，还是默认的样子又没有文件时不建 */
export async function writeCommands(vault: Vault, raw: unknown): Promise<CmdConfig> {
  const c = normalizeCommands(raw)
  const p = vault.abs(COMMANDS_FILE)
  const cur = await readFile(p, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null
    throw e
  })
  if (!(cur === null && sameAsDefault(c))) await writeQueued(p, commandsJson(c), { mkdir: true })
  return c
}

/** 命令表里默认的键（界面还没交过来之前用；界面一打开库就交） */
const defaultKey = (id: string): string | null => keyDef(id)?.keys?.[0] ?? null
const PAGE_IDS = ['translate', 'clip-selection', 'quote-selection']
const defaultPage = (): Record<string, string | null> => Object.fromEntries(PAGE_IDS.map((id) => [id, defaultKey(id)]))
function defaultForward(): Set<string> {
  const page = new Set(PAGE_IDS.flatMap((id) => keyDef(id)?.keys ?? []))
  return new Set(KEYMAP.filter((d) => d.area === 'app' && isRebindable(d) && !d.noForward).flatMap((d) => d.keys ?? []).filter((k) => !page.has(k)))
}

/** 网页、视频有焦点时要转给界面的组合键 */
let forward = defaultForward()
/** 菜单栏上每一项显示的键：命令的 id → 键（null 是这一条现在没有键） */
let menuKeys: Record<string, string | null> = {}
/** 网页里自己的脚本认的键（双语翻译、剪藏和引用选中的一段） */
let pageKeys = defaultPage()

/** 菜单栏上这一项现在的键（界面没交过来时是命令表里默认的） */
export const menuKey = (id: string): string | null => (id in menuKeys ? menuKeys[id]! : defaultKey(id))
export const pageKeysNow = () => pageKeys

/** 网页、视频里按下的键是不是要转给界面的：是就给「combo:⌥⌘S」 */
export function forwardedKey(input: KeyLike & { type?: string }): string | null {
  if (input.type && input.type !== 'keyDown') return null
  const c = comboOf(input)
  return c && forward.has(c) ? `combo:${c}` : null
}

/** 只在某一类网页上用的键归软件的那类网页（视频页：软件接管了视频、「记下这一刻」能用的，main/video 的 onVideoPage） */
export type KeyPage = 'video'

/** 软件占着一个键：name 是哪一条；page 有值是只在这类网页上占着，别的网页上让给 Chrome 插件 */
export interface KeyOwner {
  name: string
  page?: KeyPage
}

/**
 * 视频页上的键：命令表的 id → 键。记下这一刻、框一块问在视频设置里能改、播放进退是固定的，main/video 一开和改了设置时交过来（setVideoKeys）；
 * on 是这些键在哪儿归软件（视频设置的 keysOn：只在视频页 / 所有网页）
 */
let videoKeys: { keys: Record<string, string>; on: 'video' | 'all' } = {
  keys: Object.fromEntries(KEYMAP.filter((d) => d.area === 'video' && d.keys?.length).map((d) => [d.id, d.keys![0]!])),
  on: 'video',
}
export function setVideoKeys(keys: Record<string, string>, on: 'video' | 'all') {
  videoKeys = { keys: { ...videoKeys.keys, ...keys }, on }
}

/**
 * 这个组合键软件自己用着没有：用着就给是哪一条（命令表里的名字，或系统、编辑器的键），只在视频页上用的键带 page。
 * 网页有焦点时会用到的几样：系统和编辑器的键、转给界面的、菜单栏上的、网页里自己的脚本认的（双语翻译这类）、视频页上的。
 * Chrome 插件的快捷键（web/ext-api/commands.ts）撞上这些就不生效，软件的先；带 page 的只在那类网页上不生效
 */
export function appKeyOwner(combo: string): KeyOwner | null {
  if (RESERVED[combo]) return { name: RESERVED[combo]! }
  const nameOf = (id: string) => keyDef(id)?.name ?? id
  for (const [id, k] of Object.entries(pageKeys)) if (k === combo) return { name: nameOf(id) }
  for (const [id, k] of Object.entries(menuKeys)) if (k === combo) return { name: nameOf(id) }
  if (forward.has(combo)) {
    const d = KEYMAP.find((x) => x.keys?.includes(combo))
    return { name: d ? d.name : combo }
  }
  const sys = KEYMAP.find((x) => x.area === 'system' && x.keys?.includes(combo))
  if (sys) return { name: sys.name }
  const video = Object.entries(videoKeys.keys).find(([, k]) => k === combo)
  if (!video) return null
  return videoKeys.on === 'all' ? { name: nameOf(video[0]) } : { name: nameOf(video[0]), page: 'video' }
}

/** 网页里自己的脚本要认的键换了：告诉每个网页 */
function sendPageKeys() {
  for (const wc of webContents.getAllWebContents()) if (wc.getType() === 'webview' && !wc.isDestroyed()) wc.send('keys:page', pageKeys)
}

export function registerCommands(getVault: () => Vault, rebuildMenu: () => void) {
  ipcMain.handle('cmds:get', () => readCommands(getVault()))
  ipcMain.handle('cmds:set', (_e, c: unknown) => writeCommands(getVault(), c))
  ipcMain.handle('keys:page', () => pageKeys)
  ipcMain.handle('cmds:keys', (_e, raw: unknown) => {
    const o = (raw && typeof raw === 'object' ? raw : {}) as { forward?: unknown; menu?: unknown; page?: unknown }
    forward = new Set(Array.isArray(o.forward) ? o.forward.filter(isCombo) : [])
    const pick = (v: unknown) => (isCombo(v) ? v : null)
    const rec = (v: unknown) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([k]) => typeof k === 'string' && k.length < 60).map(([k, x]) => [k, pick(x)]))
    const menu = rec(o.menu)
    if (JSON.stringify(menu) !== JSON.stringify(menuKeys)) {
      menuKeys = menu
      rebuildMenu()
    }
    const page = { ...defaultPage(), ...rec(o.page) }
    if (JSON.stringify(page) !== JSON.stringify(pageKeys)) {
      pageKeys = page
      sendPageKeys()
    }
  })
}
