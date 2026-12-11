/**
 * 插件快捷键（manifest 的 commands，developer.chrome.com/docs/extensions/reference/api/commands）。
 * 每条命令取 Mac 上建议的键（suggested_key.mac，没有就 default），写成软件快捷键的写法（⌃⌥⇧⌘ + 键，shared/cmd-keys.ts）：
 * - 软件自己用着的键（命令表里的、网页里双语翻译这类、系统和编辑器的）归软件，插件这一条不生效，插件面板里写着撞了谁（appKeyOwner）；
 * - 只在某类网页上用的软件键（视频页上的 ⌥S 记下这一刻这些）：只在那类网页上归软件，别的网页上插件这条照样生效，插件面板里写着在哪类网页上归谁；
 *   设置 › 快捷键 › 视频里选「所有网页」时视频的键哪儿都归软件，同上一条（appKeyOwner 不带 page）；
 * - 两个插件要同一个键：先装的那个生效（Chrome 也是先到先得），后面的写着撞了谁；
 * - 生效的键：右栏网页（网页标签、插件侧边栏）有焦点时按下，_execute_action 开插件的弹窗（没有弹窗的发 action.onClicked），
 *   别的发 commands.onCommand（命令名 + 当前标签），后台没在跑就叫醒它。
 * commands.getAll 照 Chrome 回每条命令和生效的键（没生效的是空字符串；只在视频页上让给软件的照样回键，Chrome 里有键就是生效的）。
 * 没做：Chrome 的「全局」快捷键（global: true，别的软件在前面时也算）；用户在软件里给插件改键。
 */
import type { Session, WebContents } from 'electron'
import type { KeyOwner, KeyPage } from '../../commands'
import type { Ctx, Register } from './index'

/** Chrome 的写法里的键名 → 软件快捷键里的键名 */
const KEY: Record<string, string> = { Comma: ',', Period: '.', Space: 'Space', Home: '↖', End: '↘', PageUp: '⇞', PageDown: '⇟', Insert: '', Delete: '⌦', Up: '↑', Down: '↓', Left: '←', Right: '→' }

/** "Alt+Shift+P"、"Command+Shift+Y"、"MacCtrl+E" → "⌥⇧P"、"⇧⌘Y"、"⌃E"；写错的、媒体键给 null。Mac 上 Chrome 把 Ctrl 当 ⌘ */
export function comboOfSuggested(s: string): string | null {
  const parts = s.split('+').map((x) => x.trim())
  const key = parts.pop() ?? ''
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  let name: string | null = null
  if (/^[A-Z0-9]$/i.test(key)) name = key.toUpperCase()
  else if (/^F([1-9]|1[0-2])$/.test(key)) name = key
  else if (KEY[key]) name = KEY[key]!
  if (!name) return null
  const ctrl = mods.has('macctrl')
  const meta = mods.has('command') || mods.has('ctrl')
  return (ctrl ? '⌃' : '') + (mods.has('alt') ? '⌥' : '') + (mods.has('shift') ? '⇧' : '') + (meta ? '⌘' : '') + name
}

export interface ExtCommand {
  name: string
  description: string
  /** 插件建议的键（软件快捷键的写法）；没给键的是空 */
  key: string
  /** 没生效时：是谁占着（软件里一条命令的名字，或先占了这个键的插件的名字） */
  takenBy?: string
  /** 只在这类网页上被软件占着（视频页），别的网页上生效 */
  takenOn?: KeyPage
}

interface Manifest {
  commands?: Record<string, { suggested_key?: Record<string, string> | string; description?: string }>
}

export class CommandsApi {
  constructor(
    private ses: Session,
    /** 软件自己用着这个键没有（main/commands.ts 的 appKeyOwner） */
    private appOwner: (combo: string) => KeyOwner | null,
    /** 插件面板里的名字 */
    private nameOf: (extId: string) => string,
    /** 命令的说明是 __MSG_x__ 时换成字 */
    private localize: (extId: string, raw: string) => string,
    private wake: (extId: string, event: string, ...args: unknown[]) => void,
    /** 当前标签的样子（tabs.Tab） */
    private tabOf: (wc: WebContents) => unknown,
    /** _execute_action：开插件的弹窗（界面贴着按钮开） */
    private runAction: (extId: string) => void,
    /** 这个网页是不是这类网页（视频页：main/video 的 onVideoPage） */
    private isPage: (page: KeyPage, wc: WebContents) => boolean,
  ) {}

  /** 每个插件的每条命令和生效没有；按加载的先后算谁先占键 */
  private table(): Map<string, ExtCommand[]> {
    const taken = new Map<string, string>()
    const out = new Map<string, ExtCommand[]>()
    for (const ext of this.ses.extensions.getAllExtensions()) {
      const rows: ExtCommand[] = []
      for (const c of this.raw(ext)) {
        const app = c.key ? this.appOwner(c.key) : null
        const other = c.key ? taken.get(c.key) : undefined
        // 软件哪儿都占着的、先装的插件占着的：这条不生效；软件只在某类网页上占着的：别的网页上归这个插件
        const row: ExtCommand = app && !app.page ? { ...c, takenBy: app.name } : other ? { ...c, takenBy: other } : app ? { ...c, takenBy: app.name, takenOn: app.page } : c
        if (c.key && (!row.takenBy || row.takenOn)) taken.set(c.key, this.nameOf(ext.id) || ext.name)
        rows.push(row)
      }
      out.set(ext.id, rows)
    }
    return out
  }

  list(extId: string): ExtCommand[] {
    return this.table().get(extId) ?? []
  }

  private raw(ext: Electron.Extension): ExtCommand[] {
    const cmds = (ext.manifest as Manifest).commands ?? {}
    return Object.entries(cmds).map(([name, c]) => {
      const sk = c?.suggested_key
      const s = typeof sk === 'string' ? sk : (sk?.mac ?? sk?.default ?? '')
      return { name, description: this.localize(ext.id, c?.description ?? ''), key: (s && comboOfSuggested(s)) || '' }
    })
  }

  register(handle: Register) {
    handle('commands.getAll', ({ extId }: Ctx) => this.list(extId).map((c) => ({ name: c.name, description: c.description, shortcut: c.takenBy && !c.takenOn ? '' : c.key })))
  }

  /** 右栏网页里按下的键（软件没接的）：是哪个插件的哪条生效的命令就做它，做了给 true；只在某类网页上归软件的键，在那类网页上不算插件的 */
  press(combo: string, wc: WebContents): boolean {
    for (const [extId, rows] of this.table()) {
      const c = rows.find((x) => x.key === combo && (!x.takenBy || (x.takenOn && !this.isPage(x.takenOn, wc))))
      if (!c) continue
      if (/^_execute_(action|browser_action|page_action)$/.test(c.name)) this.runAction(extId)
      else this.wake(extId, 'commands.onCommand', c.name, this.tabOf(wc))
      return true
    }
    return false
  }
}
