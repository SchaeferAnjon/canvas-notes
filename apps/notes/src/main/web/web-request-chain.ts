/**
 * 一个分区的 session.webRequest 每种事件只能挂一个处理（后挂的顶掉先挂的）。内置浏览器分区上好几样都要：
 * 拦广告（plugins/adblock）、UA（web/identity.ts）、插件的拦截规则（web/ext-api/declarative-net-request.ts）。
 * 这里每种事件只挂一次，按登记的先后一个个问：
 * - 请求发出前：谁拦了（cancel）或改了去处（redirectURL）就到此为止，后面的不再问；
 * - 改请求头 / 响应头：前一个改完的头交给下一个接着改。
 * 只看不改的几样（请求头发出了、响应开始、跳转、完成、出错）也在这里挂一次，谁要看都能看（插件的 chrome.webRequest 事件用，web/ext-api/web-request.ts）。
 */
import type { Session } from 'electron'

type Handler<D, R> = (details: D, done: (r: R) => void) => void

interface Observers {
  sendHeaders: ((d: Electron.OnSendHeadersListenerDetails) => void)[]
  responseStarted: ((d: Electron.OnResponseStartedListenerDetails) => void)[]
  beforeRedirect: ((d: Electron.OnBeforeRedirectListenerDetails) => void)[]
  completed: ((d: Electron.OnCompletedListenerDetails) => void)[]
  errorOccurred: ((d: Electron.OnErrorOccurredListenerDetails) => void)[]
}

interface Chains extends Observers {
  beforeRequest: Handler<Electron.OnBeforeRequestListenerDetails, Electron.CallbackResponse>[]
  beforeSendHeaders: Handler<Electron.OnBeforeSendHeadersListenerDetails, Electron.BeforeSendResponse>[]
  headersReceived: Handler<Electron.OnHeadersReceivedListenerDetails, Electron.HeadersReceivedResponse>[]
}

/** 下一个处理看到的请求头还是一个名字一个值（几个值的用逗号接起来，和 Chromium 发出去的一样） */
const flat = (h: Record<string, string | string[]>): Record<string, string> => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v]))
const multi = (h: Record<string, string | string[]>): Record<string, string[]> => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, Array.isArray(v) ? v : [v]]))

const chains = new WeakMap<Session, Chains>()

function of(ses: Session): Chains {
  let c = chains.get(ses)
  if (c) return c
  const made: Chains = { beforeRequest: [], beforeSendHeaders: [], headersReceived: [], sendHeaders: [], responseStarted: [], beforeRedirect: [], completed: [], errorOccurred: [] }
  c = made
  chains.set(ses, c)
  ses.webRequest.onBeforeRequest((d, cb) => {
    const step = (i: number) => {
      const h = made.beforeRequest[i]
      if (!h) return cb({})
      h(d, (r) => (r.cancel || r.redirectURL ? cb(r) : step(i + 1)))
    }
    step(0)
  })
  ses.webRequest.onBeforeSendHeaders((d, cb) => {
    let headers = d.requestHeaders
    let changed = false
    const step = (i: number) => {
      const h = made.beforeSendHeaders[i]
      if (!h) return cb(changed ? { requestHeaders: headers } : {})
      h({ ...d, requestHeaders: headers }, (r) => {
        if (r.cancel) return cb(r)
        if (r.requestHeaders) ((headers = flat(r.requestHeaders)), (changed = true))
        step(i + 1)
      })
    }
    step(0)
  })
  ses.webRequest.onHeadersReceived((d, cb) => {
    let headers = d.responseHeaders
    let statusLine: string | undefined
    let changed = false
    const step = (i: number) => {
      const h = made.headersReceived[i]
      if (!h) return cb(changed ? { responseHeaders: headers, ...(statusLine ? { statusLine } : {}) } : {})
      h({ ...d, ...(headers ? { responseHeaders: headers } : {}) }, (r) => {
        if (r.cancel) return cb(r)
        if (r.responseHeaders) ((headers = multi(r.responseHeaders)), (changed = true))
        if (r.statusLine) ((statusLine = r.statusLine), (changed = true))
        step(i + 1)
      })
    }
    step(0)
  })
  // 只看不改的：没人看时也挂着（挂了的事件 Electron 才报）
  ses.webRequest.onSendHeaders((d) => made.sendHeaders.forEach((f) => f(d)))
  ses.webRequest.onResponseStarted((d) => made.responseStarted.forEach((f) => f(d)))
  ses.webRequest.onBeforeRedirect((d) => made.beforeRedirect.forEach((f) => f(d)))
  ses.webRequest.onCompleted((d) => made.completed.forEach((f) => f(d)))
  ses.webRequest.onErrorOccurred((d) => made.errorOccurred.forEach((f) => f(d)))
  return c
}

/** 往内置浏览器分区的请求处理里加一个（先登记的先问） */
export function webRequestChain(ses: Session) {
  return {
    onBeforeRequest: (h: Handler<Electron.OnBeforeRequestListenerDetails, Electron.CallbackResponse>) => void of(ses).beforeRequest.push(h),
    onBeforeSendHeaders: (h: Handler<Electron.OnBeforeSendHeadersListenerDetails, Electron.BeforeSendResponse>) => void of(ses).beforeSendHeaders.push(h),
    onHeadersReceived: (h: Handler<Electron.OnHeadersReceivedListenerDetails, Electron.HeadersReceivedResponse>) => void of(ses).headersReceived.push(h),
    /** 只看不改 */
    observe<K extends keyof Observers>(event: K, f: Observers[K][number]) {
      ;(of(ses)[event] as Observers[K][number][]).push(f)
    },
  }
}
