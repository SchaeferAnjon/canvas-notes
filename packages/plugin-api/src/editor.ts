/**
 * 受信任插件在软件窗口里用的编辑器（task-ubzwo B 线）：开着的文档、往光标处插、后台改了整篇合进去、闪一下、
 * 在一段下面显示内容、不写进文件（翻译的译文卡）。照 Obsidian 的 Editor：插件拿到的是一篇文档，不碰 CodeMirror。
 * 单独运行的插件用 chrome.canvasNotes.editor（只有选中的字、在光标处插、替换选中）。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './app'

/** 文档里的一段（字的位置，从 0 数） */
export interface TextRange {
  from: number
  to: number
}

/** 一段下面弹的那张卡：标题、结果怎么来；卡上有拷贝、重试、问 AI、关闭，点别处、Esc 收起，跟着滚动走 */
export interface BelowCard {
  /** 卡要处理的原文（问 AI 时带上） */
  text: string
  /** 取结果（翻译：译文）；抛错时卡上写原因和「重试」 */
  load(): Promise<string>
}

/** 一篇开着的文档 */
export interface EditorDoc {
  readonly path: string
  /** 现在编辑器里要存盘的字（可能还没存）；文末只在屏上的空行不算 */
  readonly text: string
  readonly readOnly: boolean
  /** 编辑器有没有焦点 */
  focused(): boolean
  /** 在光标处插一段（插成单独一块）；focus: false 不抢焦点、光标留在原处 */
  insertAtCursor(md: string, opts?: { focus?: boolean }): TextRange
  /** 整篇换成 next：只改不同的那几处，不进撤销（后台同步来的），光标跟着它自己那一行、不落进新插进来的字里 */
  sync(next: string): void
  /** 存盘 */
  save(): Promise<void>
  /** 滚到这一段（在中间） */
  scrollTo(pos: number): void
  /** 这一段闪一下（插进来、找到了） */
  flash(range: TextRange): void
  /** 在这一段下面弹一张卡显示内容，不写进文件 */
  showBelow(range: TextRange, card: BelowCard): void
}

/** 中间这一栏现在开着什么 */
export interface CenterView {
  kind: 'doc' | 'board' | 'other' | 'none'
  /** 开着的笔记或白板的路径（别的是 null） */
  path: string | null
  /** 开着的是可以打字的文档时是它 */
  doc: EditorDoc | null
}

export interface EditorAppApi {
  /** 中间这一栏 */
  center(): CenterView
  /** 中间这一栏里正在看的那篇文档（分栏时取有焦点的那一边，没有就取第一个） */
  visible(): EditorDoc | null
  /** 哪个标签开着这一篇（不只中间这一栏） */
  find(path: string): EditorDoc | null
  /** 在中间打开一篇；开好了（编辑器挂上了）回那篇，4 秒没开好回 null */
  open(path: string): Promise<EditorDoc | null>
}

declare module './app' {
  interface AppContext {
    editor: EditorAppApi
  }
}
