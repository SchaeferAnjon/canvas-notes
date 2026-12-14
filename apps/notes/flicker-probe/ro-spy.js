// 「ResizeObserver loop」是谁（task-b1xpz）：页面最早换掉 ResizeObserver，记下每个观察器是在哪建的；
// 同一帧里回调过的都记着，一出 loop 报错就把这一帧回调过几次、是哪几个打到 console（RO-LOOP …）
;(() => {
  const Native = window.ResizeObserver
  const fired = []
  class Spy extends Native {
    constructor(cb) {
      const where = (new Error().stack || '').split('\n').slice(2, 6).map((s) => s.trim().replace(/\(file:\/\/\/.*\/assets\//, '(').replace(/^at /, '')).join(' < ')
      super((entries, obs) => {
        fired.push(where)
        cb(entries, obs)
      })
    }
  }
  window.ResizeObserver = Spy
  const tick = () => {
    fired.length = 0
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  window.addEventListener('error', (e) => {
    if (!/ResizeObserver loop/.test(e.message)) return
    const c = {}
    for (const w of fired) c[w] = (c[w] || 0) + 1
    console.warn('RO-LOOP ' + JSON.stringify(c))
  })
})()
