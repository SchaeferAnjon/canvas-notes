/**
 * 验收台（e2e/ext-bench.spec.ts）的探针：插件的后台（service worker）和插件自己的页面里，给 chrome、browser 套一层只记账的壳，
 * 插件碰到我们没有的 chrome.xxx / browser.xxx 时在控制台打一行「[cn-probe] missing chrome.xxx」，验收台从控制台收。
 * 测试运行时才由验收台注册（最后注册，跑在软件和 electron-chrome-extensions 的预加载之后，看到的是补完的 chrome），软件本身不带它。
 * 只记不改：壳的目标就是原来的对象（冻住的照样是冻住的），每一项原样给回去，所以只看得到第一层（chrome.xxx），看不到 chrome.xxx.yyy。
 * 再打一行「[cn-probe] on; browser=…」：插件环境里有没有 browser、和 chrome 是不是同一个。
 */
const { contextBridge } = require('electron')

function probe() {
  const real = globalThis.chrome
  if (!real || !real.runtime || !real.runtime.id) return
  const seen = new Set()
  const say = (what) => {
    if (seen.has(what)) return
    seen.add(what)
    console.warn('[cn-probe] missing ' + what)
  }
  // JS 自己会去摸的（Promise、JSON、打印），不算插件要接口
  const IGNORE = new Set(['then', 'toJSON', 'constructor', 'prototype', 'length', 'name', 'inspect', 'nodeType', 'asymmetricMatch', '$$typeof', 'toString', 'valueOf'])
  const wrap = (path, obj) =>
    new Proxy(obj, {
      get(t, k) {
        const v = Reflect.get(t, k)
        if (v === undefined && typeof k === 'string' && !IGNORE.has(k) && !k.startsWith('__')) say(path + '.' + k)
        return v
      },
    })
  const b = globalThis.browser
  try {
    Object.defineProperty(globalThis, 'chrome', { value: wrap('chrome', real), configurable: true, writable: true, enumerable: true })
    if (b && b !== real) Object.defineProperty(globalThis, 'browser', { value: wrap('browser', b), configurable: true, writable: true, enumerable: true })
    console.warn('[cn-probe] on; browser=' + (b ? (b === real ? 'same' : 'other') + ' windows=' + typeof b.windows + ' commands=' + typeof b.commands : 'none'))
  } catch (e) {
    console.warn('[cn-probe] cannot wrap chrome: ' + e.message)
  }
}

let ext = false
try {
  ext = process.type === 'service-worker' || location.href.startsWith('chrome-extension://')
} catch {
  ext = false
}
if (ext) {
  try {
    contextBridge.executeInMainWorld({ func: probe })
  } catch (e) {
    console.warn('[cn-probe] not installed: ' + e.message)
  }
}
