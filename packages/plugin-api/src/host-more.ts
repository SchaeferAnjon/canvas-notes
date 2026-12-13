/**
 * 受信任的插件（在软件里运行）另外拿到的几样（A 线，task-ubzwo）：剪藏、视频、课程笔记照规范改的时候缺的，经这一层用软件的本事，不引软件里面的代码。
 *
 * 窗口那一半（AppContext）：
 * - nav：打开设置 › AI、设置里某一行（设置 › 快捷键的、设置 › AI 的）、别的插件的设置整页，收起设置；
 * - plugins：别的自带插件的开关和设置（剪藏小窗里「带上译文」是翻译插件的一项）；
 * - vault（类型在 vault.ts）：库的名字、文件夹、笔记名、Markdown 里写路径、库的语言；
 * - time：钟点、日期的写法；
 * - ui：软件版本、AI 那一家的标志（网站图标在 ctx.browser.Favicon，命令的键在 ctx.commands）；
 * - AppPlugin.commands：⌘K 里按当前网页给的几条命令；
 * - AppPlugin.useJob：底栏「后台在做的事」里自己那一件（带进度、点开是插件自己画的详情，暂停、停止这种按钮插件自己放）。
 *
 * 主进程那一半（MainContext）：
 * - vault（类型在 vault.ts）：打开着的库（读写文件、新建一篇、照库里现在的字改、搜、提交几个文件），写完告诉界面；
 * - setSettings：插件自己改自己的设置；
 * - tabs：右栏或后台那一页网页里取网址（带着网站的登录）、取正文。
 */
import type { ComponentType, ReactNode } from 'react'

/** 底栏「后台在做的事」里的一件 */
export interface StatusJob {
  id: string
  icon: 'wand' | 'cloud-download' | 'note' | 'search'
  text: string
  /** 有几个、共几个：后面画一条细进度 */
  progress?: { done: number; total: number }
  /** 点开的详情（插件自己画） */
  detail?: ReactNode
  /** 暂停着：不转圈，画暂停的图标 */
  paused?: boolean
}

/** ⌘K 里的一条命令（只在某些网页上才有的那种，按当前网页给；一直有的写在清单 contributes.commands 或 keys 里） */
export interface PluginCommand {
  /** 命令表里的身份（快捷键、钉住按它记） */
  id?: string
  name: string
  hint?: string
  icon: import('@cn/design').CodiconName
  /** 交给 AI 跑的命令：左边画跑它的那一家的标志（translate：翻译那一家） */
  ai?: 'translate' | 'chat'
  /** 没打字时在哪一组（web 网页、more 更多命令……） */
  home?: string
  run(): void
}

declare module './app' {
  interface AppPlugin {
    /** ⌘K 里按当前网页给的几条命令（视频页上「显示 / 隐藏视频条」） */
    commands?(page: import('./app').WebPage | null): PluginCommand[]
    /** 底栏「后台在做的事」里这个插件那一件（hook）；没有在做是 null */
    useJob?(openNote: (path: string) => void): StatusJob | null
  }
  interface AppContext {
    nav: {
      /** 设置 › AI */
      openAiSettings(): void
      /** 设置里的某一行（设置 › 快捷键 里那一行的 id：k-cmd-<命令 id>） */
      openSettingsAt(row: string): void
      /** 设置里的某一页 */
      openSettingsPage(page: string): void
      /** 某个插件的设置整页（别的插件的也行） */
      openPluginSettings(id: string, page?: string): void
      closePluginSettings(): void
      /** 收起设置框（设置整页里点了「在右栏登录」这类要去别处的） */
      closeSettings(): void
    }
    plugins: {
      /** 别的插件：开没开、设置（hook 版在 use 里，开关、设置变了重画） */
      info(id: string): { enabled: boolean; settings: Record<string, unknown> } | undefined
      use(): void
      /** 插件表变了（开关、设置） */
      onChanged(cb: () => void): () => void
      setSettings(id: string, patch: Record<string, unknown>): Promise<void>
    }
    time: {
      /** 14:32 */
      clock(ms: number): string
      /** 12月9日 */
      date(ms: number): string
    }
    ui: {
      /** 软件版本（关于那一页写） */
      useVersion(): string
      /** AI 那一家的标志：job 是哪一种活（quick 快模型、chat 对话） */
      AiIcon: ComponentType<{ job: 'quick' | 'chat'; size?: number }>
    }
  }
}

/** 网页里取东西（ctx.tabs） */
export interface MainTabs {
  /** 在这一页里取一个网址（和网页自己发的请求一样，带着这个网站的登录），回字 */
  fetch(wc: import('electron').WebContents, url: string): Promise<string>
  /** 这一页的正文（和剪藏、chrome.canvasNotes.web.toMarkdown 同一份） */
  extract(wc: import('electron').WebContents): Promise<{ url: string; title: string; markdown: string; byline?: string; published?: string }>
}

declare module './main' {
  interface MainContext<S> {
    /** 插件自己改自己的设置（存下、界面和网页都知道） */
    setSettings(patch: Partial<S>): void
    tabs: MainTabs
  }
}
