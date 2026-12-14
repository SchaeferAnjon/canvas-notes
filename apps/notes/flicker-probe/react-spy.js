// 谁在 React 每次提交以后又排了一个更新（task-b1xpz）：装成 React DevTools 的钩子，每次提交（含 effect 跑完）后
// 看根上还有没有同步 / 连续 / 默认这几档的更新没做；有就沿着 fiber 树找出身上挂着更新的组件，按名字记次数（window.__rspy）
;(() => {
  const spy = { commits: 0, leftover: 0, who: {} }
  window.__rspy = spy
  const name = (f) => {
    const t = f.type
    if (!t) return null
    if (typeof t === 'string') return null
    return t.displayName || t.name || (t.render && (t.render.displayName || t.render.name)) || null
  }
  const look = (root) => {
    spy.commits++
    if (!(root.pendingLanes & 42)) return
    spy.leftover++
    const seen = new Set()
    const walk = (f, depth) => {
      for (let c = f; c; c = c.sibling) {
        if ((c.lanes & 42) || (c.alternate && c.alternate.lanes & 42)) {
          // 往上找第一个有名字的组件
          let p = c
          while (p && !name(p)) p = p.return
          const n = (p && name(p)) || '?'
          if (!seen.has(n)) {
            seen.add(n)
            spy.who[n] = (spy.who[n] || 0) + 1
          }
        }
        if (c.child && ((c.childLanes & 42) || (c.alternate && c.alternate.childLanes & 42))) walk(c.child, depth + 1)
      }
    }
    walk(root.current, 0)
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject() {
      return 1
    },
    onScheduleFiberRoot() {},
    onCommitFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot(_id, root) {
      look(root)
    },
    checkDCE() {},
  }
})()
