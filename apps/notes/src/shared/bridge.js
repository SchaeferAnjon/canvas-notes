/* 画布笔记课件桥（技能里的 templates/bridge.js）：把这一段原样放进课件末尾的 <script> 里，不要用 src 引用。
   在画布笔记里打开：画布笔记回一声，每张卡片底下出「问 AI」，点开在卡里出小输入框，回车发送到右栏 AI；
   在浏览器或 VS Code 里打开：0.4 秒没人回，按钮是「拷贝问题」，拷的是「《课件》第 N 步「标题」：问题」和文件路径。
   卡片：class="step" 或带 data-step 的元素；第几步取 data-step（没有按先后数）；标题取 data-title（没有取 h2 的字）；
   按钮放进卡片里的 [data-ask]，没有就加在卡片末尾。课件自己的脚本能用 window.cnBridge.read('数据.csv') 读同一个文件夹里的文件。 */
;(function () {
  if (window.cnBridge) return
  var host = null
  var waits = {}
  var seq = 0
  var said = {}
  var ICON = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.5l1.6 3.9 3.9 1.6-3.9 1.6L8 12.5 6.4 8.6 2.5 7l3.9-1.6z"/></svg>'
  var CSS =
    '.cnb-foot{display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:10px;padding-top:8px;border-top:1px solid var(--line,rgba(127,127,127,.25))}' +
    '.cnb-said{font-size:12px;color:var(--t3,#888)}' +
    '.cnb-btn{display:inline-flex;align-items:center;gap:5px;font:12.5px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;border:1px solid var(--line,rgba(127,127,127,.3));background:var(--card,transparent);color:var(--t1,inherit);border-radius:6px;padding:3px 10px;cursor:pointer}' +
    '.cnb-btn svg{width:13px;height:13px}' +
    '.cnb-box{display:none;margin-top:8px;gap:6px}.cnb-box.on{display:flex}' +
    '.cnb-box textarea{flex:1;font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;border:1px solid var(--line,rgba(127,127,127,.3));border-radius:6px;padding:6px 8px;background:var(--bg,transparent);color:var(--t1,inherit);resize:none;height:52px}' +
    '.cnb-box button{align-self:flex-end;font:12.5px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;border:0;border-radius:6px;padding:4px 12px;background:var(--t1,#222);color:var(--bg,#fff);cursor:pointer}'

  function cards() {
    return [].slice.call(document.querySelectorAll('[data-step], section.step'))
  }
  function numOf(card) {
    var n = parseInt(card.getAttribute('data-step') || '', 10)
    return n > 0 ? n : cards().indexOf(card) + 1
  }
  function titleOf(card) {
    var t = card.getAttribute('data-title')
    if (t) return t
    var h = card.querySelector('h2, h3')
    return h ? h.textContent.replace(/^\s*第\s*\d+\s*步\s*/, '').trim() : ''
  }
  function idOf(card) {
    if (!card.id) card.id = 'cnb-' + numOf(card)
    return card.id
  }
  /** 那一步的内容（给 AI 看）：去掉按钮和输入框 */
  function textOf(card) {
    var c = card.cloneNode(true)
    ;[].forEach.call(c.querySelectorAll('[data-ask], .cnb-box, script, style'), function (x) {
      x.remove()
    })
    return (c.textContent || '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim().slice(0, 4000)
  }
  function course() {
    return (document.title || '').trim()
  }
  /** 这个文件在哪：画布笔记给的路径；浏览器里是地址 */
  function where() {
    if (host && host.file) return host.file
    return location.protocol === 'file:' ? decodeURIComponent(location.pathname) : location.href
  }
  function copy(text) {
    var done = function () {
      return true
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(done, function () {
        return legacy(text)
      })
    } catch (e) {}
    return Promise.resolve(legacy(text))
  }
  function legacy(text) {
    var ta = document.createElement('textarea')
    ta.value = text
    ta.style.cssText = 'position:fixed;left:-9999px;top:0'
    document.body.appendChild(ta)
    ta.select()
    var ok = false
    try {
      ok = document.execCommand('copy')
    } catch (e) {}
    ta.remove()
    return ok
  }
  function can(cap) {
    return !!host && host.caps.indexOf(cap) >= 0
  }
  function post(m) {
    if (parent !== window) parent.postMessage(m, '*')
  }
  function sayOn(card, text) {
    said[idOf(card)] = text
    var s = card.querySelector('.cnb-said')
    if (s) s.textContent = text
  }

  function paint() {
    if (!document.getElementById('cnb-css')) {
      var st = document.createElement('style')
      st.id = 'cnb-css'
      st.textContent = CSS
      document.head.appendChild(st)
    }
    cards().forEach(function (card) {
      var foot = card.querySelector('[data-ask]')
      if (!foot) {
        foot = document.createElement('div')
        foot.setAttribute('data-ask', '')
        card.appendChild(foot)
      }
      foot.classList.add('cnb-foot')
      var ask = can('ask')
      foot.innerHTML = '<span class="cnb-said"></span><button type="button" class="cnb-btn">' + (ask ? ICON + '问 AI' : '拷贝问题') + '</button>'
      foot.querySelector('.cnb-said').textContent = said[idOf(card)] || ''
      var box = card.querySelector('.cnb-box')
      if (!box) {
        box = document.createElement('div')
        box.className = 'cnb-box'
        box.innerHTML = '<textarea placeholder="对这一步提问"></textarea><button type="button">发送</button>'
        card.appendChild(box)
      }
      var ta = box.querySelector('textarea')
      var send = function () {
        var q = ta.value.trim()
        if (!q) return ta.focus()
        var n = numOf(card)
        var title = titleOf(card)
        box.classList.remove('on')
        ta.value = ''
        if (can('ask')) {
          post({ cn: 'ask', q: q, n: n, title: title, card: idOf(card), text: textOf(card) })
          sayOn(card, '已发送到右栏 AI')
        } else {
          var text = '《' + course() + '》第 ' + n + ' 步「' + title + '」：' + q + '\n文件：' + where()
          copy(text).then(function (ok) {
            sayOn(card, ok === false ? '无法拷贝' : '已拷贝问题')
          })
        }
      }
      box.querySelector('button').onclick = send
      ta.onkeydown = function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault()
          send()
        } else if (e.key === 'Escape') box.classList.remove('on')
      }
      foot.querySelector('.cnb-btn').onclick = function () {
        box.classList.toggle('on')
        if (box.classList.contains('on')) ta.focus()
      }
    })
  }

  addEventListener('message', function (e) {
    if (e.source !== parent || parent === window) return
    var d = e.data || {}
    if (d.cn === 'hello') {
      host = { caps: Array.isArray(d.caps) ? d.caps : [], file: typeof d.file === 'string' ? d.file : '' }
      paint()
    } else if (d.cn === 'noted') {
      var card = document.getElementById(d.card)
      if (card) sayOn(card, d.note ? '已记录到《' + d.note + '》' : '')
    } else if ((d.cn === 'file' || d.cn === 'error') && waits[d.id]) {
      var w = waits[d.id]
      delete waits[d.id]
      if (d.cn === 'file') w.ok(d.data)
      else w.no(new Error(d.message || 'error'))
    }
  })

  /** 课件自己的脚本用：读同一个文件夹里的文件（不给名字是列出文件） */
  window.cnBridge = {
    read: function (name) {
      if (!can('folder')) return Promise.reject(new Error('cnBridge: folder'))
      var id = ++seq
      return new Promise(function (ok, no) {
        waits[id] = { ok: ok, no: no }
        post({ cn: 'read', id: id, name: name })
      })
    },
  }

  // 画布笔记那边可能还没挂上监听：没回话再说几次（先画成「拷贝问题」，回话了再换成「问 AI」）
  post({ cn: 'hi' })
  ;[200, 600, 1500, 3000].forEach(function (ms) {
    setTimeout(function () {
      if (!host) post({ cn: 'hi' })
    }, ms)
  })
  setTimeout(function () {
    if (!host) paint()
  }, 400)
})()
