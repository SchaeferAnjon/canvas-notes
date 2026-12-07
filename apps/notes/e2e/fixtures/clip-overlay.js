/*
 * 剪藏去处施工的对照图、交付页动图上的标注（指针、点一下的圈、顶上的步骤说明、键帽），取自设计稿 design/clip-redesign/overlay.js 的标注那一半；
 * 界面本身是真软件。录的时候藏掉软件自己的悬停提示（指针是画上去的）。e2e/clip-build-shots.spec.ts 先 CR.init()。
 */
;(() => {
  const CR = {}
  window.CR = CR
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const CSS = `
  .cr-cap{position:fixed;z-index:2000;left:50%;top:9px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;height:34px;padding:0 16px 0 8px;
    border-radius:10px;background:rgba(24,22,30,.88);color:#fff;font:500 15px var(--sans);box-shadow:0 6px 24px rgba(0,0,0,.25);white-space:nowrap;
    -webkit-font-smoothing:antialiased;text-autospace:normal}
  .cr-cap .no{width:22px;height:22px;border-radius:6px;background:rgba(255,255,255,.16);display:grid;place-items:center;font:600 13px var(--sans)}
  .cr-cap kbd{font:600 13px var(--sans);background:#fff;color:#16141c;border-radius:6px;padding:2px 7px;box-shadow:0 2px 0 rgba(255,255,255,.35)}
  .cr-key{position:fixed;z-index:2001;display:flex;gap:4px;pointer-events:none;transform:translate(-50%,0)}
  .cr-key kbd{min-width:34px;height:34px;display:grid;place-items:center;padding:0 8px;border-radius:8px;background:rgba(24,22,30,.9);color:#fff;
    font:600 17px var(--sans);box-shadow:0 3px 0 rgba(0,0,0,.35),0 8px 20px rgba(0,0,0,.25)}
  .cr-key.down kbd{transform:translateY(2px);box-shadow:0 1px 0 rgba(0,0,0,.35),0 6px 16px rgba(0,0,0,.2)}
  .cr-cur{position:fixed;z-index:2002;left:0;top:0;width:22px;height:28px;pointer-events:none;transform-origin:2px 2px}
  .cr-ring{position:fixed;z-index:2001;border-radius:50%;pointer-events:none;border:2px solid color-mix(in srgb,var(--acc) 80%,white);transform:translate(-50%,-50%)}
  .shell-tip{display:none!important}
  `
  const el = (html) => {
    const t = document.createElement('template')
    t.innerHTML = html.trim()
    return t.content.firstElementChild
  }
  const put = (key, node) => {
    document.querySelector(`[data-crk="${key}"]`)?.remove()
    node.setAttribute('data-crk', key)
    document.body.appendChild(node)
    return node
  }
  CR.drop = (...keys) => keys.forEach((k) => document.querySelector(`[data-crk="${k}"]`)?.remove())

  CR.init = () => {
    if (!document.getElementById('cr-css')) {
      const s = document.createElement('style')
      s.id = 'cr-css'
      s.textContent = CSS
      document.head.appendChild(s)
    }
  }

  /** 元素的中心（窗口坐标），给测试挪指针用 */
  CR.at = (sel) => {
    const e = document.querySelector(sel)
    if (!e) throw new Error('找不到 ' + sel)
    const r = e.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }
  }

  // ---------------------------------------------------------------- 指针、点一下、键帽、说明条
  const ARROW = `<svg class="cr-cur" viewBox="0 0 22 28" width="22" height="28"><path d="M2 2 L2 22 L7.2 17.2 L10.6 25 L14 23.6 L10.7 16 L17.6 16 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`
  CR.cursor = (x, y, press = false) => {
    let c = document.querySelector('[data-crk="cur"]')
    if (!c) c = put('cur', el(ARROW))
    c.style.transform = `translate(${x - 2}px,${y - 2}px) scale(${press ? 0.88 : 1})`
  }
  CR.ring = (x, y, k) => {
    if (k === null) return CR.drop('ring')
    const n = put('ring', el('<div class="cr-ring"></div>'))
    const d = 14 + k * 26
    Object.assign(n.style, { left: x + 'px', top: y + 'px', width: d + 'px', height: d + 'px', opacity: String(1 - k * 0.75) })
  }
  CR.caption = (no, html) => {
    if (!html) return CR.drop('cap')
    put('cap', el(`<div class="cr-cap"><span class="no">${no}</span><span>${html}</span></div>`))
  }
  CR.key = (x, y, keys, down = false) => {
    if (!keys) return CR.drop('key')
    const n = put('key', el(`<div class="cr-key${down ? ' down' : ''}">${keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('')}</div>`))
    Object.assign(n.style, { left: x + 'px', top: y + 'px' })
  }

})()
