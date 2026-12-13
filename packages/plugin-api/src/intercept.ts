/**
 * 截获网页请求（task-ubzwo B 线）：只给画布笔记自带的插件（清单 canvas_notes.privileged 写 "web.intercept"）。
 * 读右栏网页自己发出去的几种请求的回答（微信读书阅读页「划线」的请求：划完马上去取新的那一段），读完原样放行，网页照常拿到；不改、不拦。
 * 软件用 Chrome 调试接口的 Fetch 域在「回答」那一步停一下；开发者工具开着时挂不上，就当拿不到。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './main'
import type { WebContents } from 'electron'

/** 截到的一个回答 */
export interface InterceptedResponse {
  /** 哪个网页发的 */
  wc: WebContents
  url: string
  /** 请求发出去的内容（POST 的） */
  posted: string
  body: string
}

export interface InterceptApi {
  /** 要读哪几种请求的回答（Chrome 的网址写法：'*\/web\/book\/addBookmark*'），activate 时登记 */
  watch(patterns: string[]): void
  /** 给这个网页挂上（挂过就不再挂）；挂不上回 false */
  attach(wc: WebContents): Promise<boolean>
  /** 截到一个回答（只给登记过的网址） */
  onResponse(cb: (r: InterceptedResponse) => void): () => void
}

declare module './main' {
  interface MainContext<S> {
    /** 只给清单里写了 privileged: "web.intercept" 的自带插件；没写的一用就报错 */
    intercept: InterceptApi
  }
}
