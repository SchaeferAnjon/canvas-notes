/**
 * 插件「提供一项服务」（task-ubzwo B 线）：一个插件登记一项有名字的服务，软件和别的插件按名字用，不引那个插件的代码。
 * 照 VS Code 扩展的 exports / Obsidian 插件互相调用的做法，只是名字和类型写在这个包里（Services 表），谁登记、谁用都对得上。
 *
 * 三处各有一张表：主进程（MainServices）、软件窗口（AppServices）、右栏网页里插件自己的脚本（PageServices）。
 * 服务的类型由各自的合同文件往表里加（declaration merging），比如翻译服务在 translate.ts。
 * 登记的插件停用了，服务照旧在（插件开关只管它自己的按钮）；要不要用由服务自己的 available() 之类说。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './app'
import type {} from './main'

/** 主进程里能登记的服务：名字 → 类型 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface MainServices {}
/** 软件窗口里能登记的服务 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AppServices {}
/** 网页里插件脚本登记的服务（同一个网页里软件自己的脚本用） */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface PageServices {}

export interface ServicesApi<M> {
  /** 登记一项服务（同名的后登记的盖掉前面的）；返回撤掉的函数 */
  provide<K extends keyof M & string>(name: K, impl: M[K]): () => void
  /** 拿一项服务；还没人登记是 null */
  get<K extends keyof M & string>(name: K): M[K] | null
  /** 有服务登记、撤掉了 */
  onChanged(cb: () => void): () => void
}

/** 服务表（三处共用这一份实现；软件里各建一张，插件经 ctx.services 用） */
export class ServiceRegistry<M> implements ServicesApi<M> {
  private impls = new Map<string, unknown>()
  private subs = new Set<() => void>()

  provide<K extends keyof M & string>(name: K, impl: M[K]): () => void {
    this.impls.set(name, impl)
    this.subs.forEach((f) => f())
    return () => {
      if (this.impls.get(name) !== impl) return
      this.impls.delete(name)
      this.subs.forEach((f) => f())
    }
  }

  get<K extends keyof M & string>(name: K): M[K] | null {
    return (this.impls.get(name) as M[K] | undefined) ?? null
  }

  onChanged(cb: () => void): () => void {
    this.subs.add(cb)
    return () => this.subs.delete(cb)
  }
}

declare module './main' {
  interface MainContext<S> {
    /** 主进程里的服务：登记自己的、拿别的插件的 */
    services: ServicesApi<MainServices>
  }
}

declare module './app' {
  interface AppContext {
    /** 软件窗口里的服务：登记自己的、拿别的插件的 */
    services: ServicesApi<AppServices>
  }
}
