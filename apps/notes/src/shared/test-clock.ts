/**
 * 测试模式的时钟（CN_E2E_NOW，task-d5lwr）：把这个环境里的 Date 换成「从给定那一刻起照常往前走」的钟，
 * 待办分「今天 / 过期」、写 ✅ 的日子、「同步于今天 21:25」这类跟着日子走的地方，测试跨过零点也不变。
 * 主进程（test-mode.ts）和界面（预加载用 contextBridge.executeInMainWorld 在页面自己的环境里跑它）用同一个差值调它，
 * 软件里取「现在」的写法（Date.now()、new Date()、Date()）全都跟着走，不用一处处改。
 * 只有测试模式又给了 CN_E2E_NOW 才调；正常使用谁也不调它，Date 还是原来的。
 * 要整段自给自足：executeInMainWorld 只把函数的源码带过去，用不到这个文件里别的东西。
 */
export function skewClock(skewMs: number): void {
  const Real = Date
  const now = () => Real.now() + skewMs
  // 当函数调（Date()）给字符串；new 时不带参数给「现在」，带参数照原样
  function Skewed(this: unknown, ...args: unknown[]): Date | string {
    if (!new.target) return new Real(now()).toString()
    return args.length ? new (Real as unknown as new (...a: unknown[]) => Date)(...args) : new Real(now())
  }
  Skewed.prototype = Real.prototype
  Object.defineProperties(Skewed, {
    name: { value: 'Date' },
    length: { value: 7 },
    now: { value: now, writable: true, configurable: true },
    parse: { value: Real.parse, writable: true, configurable: true },
    UTC: { value: Real.UTC, writable: true, configurable: true },
  })
  // new Date().constructor === Date 照样成立
  Object.defineProperty(Real.prototype, 'constructor', { value: Skewed, writable: true, configurable: true })
  ;(globalThis as { Date: unknown }).Date = Skewed
}
