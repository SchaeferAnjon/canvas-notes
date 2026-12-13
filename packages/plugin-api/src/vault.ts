/**
 * 受信任插件直接读写库（task-ubzwo，A 线、B 线合成一份）：照 Obsidian 的 app.vault，读、先比后写、新建、搜、提交自己挑说明。
 * 单独运行的插件只能经 chrome.canvasNotes.notes（每次写都是单独一次提交、说明写插件名）；受信任的插件（微信读书同步书摘、
 * 书签管家存进库）要自己定一次提交里有哪几篇、提交说明写什么，和以前一样。
 * 还有库的语言：分类文件夹在中文库、英文库里叫什么（「阅读」「Reading」），换了库跟着变。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './app'
import type {} from './main'

/** 库里八个分类文件夹（中文原名） */
export type VaultCategory = '收件箱' | '课程' | '阅读' | '剪藏' | '周记' | '写作' | '项目' | '生活'

/** 受信任的插件在主进程里拿到的库（ctx.vault）：这几样都要清单里写了 notes.read / notes.write */
export interface MainVault {
  /** 有没有开着的库 */
  isOpen(): boolean
  /** 库的根目录（绝对路径）；没打开库时报错 */
  root(): string
  /** 库里的相对路径换成绝对路径（出了库报错）、反过来 */
  abs(rel: string): string
  rel(abs: string): string
  /** 读一篇（相对库的路径）；没有这一篇抛错 */
  read(path: string): Promise<string>
  /** 先比后写：磁盘上还是 base 才写；不是了回磁盘上现在的字（照它再合一次） */
  write(path: string, text: string, base: string): Promise<{ ok: true } | { ok: false; diskText: string }>
  /** 在一个文件夹里新建一篇（同名的已经有了加「 2」），回新的路径 */
  create(folder: string, name: string, text: string): Promise<string>
  /** 按字搜，和软件的搜索同一份 */
  search(query: string, limit?: number): Promise<{ path: string }[]>
  /** 这几篇上用户还没提交的改动先单独提交一次（说明照软件自己的「改了哪几篇」），插件接着提交的那次里只有插件改的 */
  commitPending(paths: string[]): Promise<void>
  /** 提交这几篇，说明照写；没有改动回 null */
  commit(paths: string[], message: string): Promise<string | null>
  /** 告诉开着这一篇的编辑器：文件被插件改了（照外部改动合进去，正在打的字不丢） */
  noteChanged(path: string, text: string): void
  /** 左栏文件表重读 */
  filesChanged(): void
  /** 记一条活动（首页「最近」）：clip 剪藏、存进库 */
  logActivity(kind: 'clip', path: string): Promise<void>
  /** 笔记属性里写时间的写法（「2026-12-12 14:03」） */
  stamp(d: Date): string
  /** 分类文件夹在这个库里叫什么（英文库「阅读」是 Reading） */
  folder(cat: VaultCategory): string
  /** 换了库、库的语言变了 */
  onLangChanged(cb: () => void): () => void
}

/** 软件窗口里的库（ctx.vault）：名字、文件夹、笔记名、Markdown 里写路径、库的语言 */
export interface AppVault {
  /** 库的名字 */
  name(): string
  /** 库里所有文件夹（相对库的根目录） */
  folders(): string[]
  /** 收件箱文件夹的名字 */
  inbox(): string
  /** 一篇的名字（去掉文件夹和 .md） */
  title(path: string): string
  /** 路径写进 Markdown 链接：有空格、括号的包成 <…> */
  mdUrl(path: string): string
  /** 分类文件夹在这个库里叫什么（英文库「阅读」是 Reading） */
  folder(cat: VaultCategory): string
  /** 换了库、库的语言变了 */
  onLangChanged(cb: () => void): () => void
}

declare module './app' {
  interface AppContext {
    vault: AppVault
  }
}

declare module './main' {
  interface MainContext<S> {
    vault: MainVault
  }
}
