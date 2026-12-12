/**
 * MathJax 3 的公式在网页里只剩画出来的样子：在网页自己的世界里（MathJax 在那儿）把每个公式的原文写到容器的 data-cn-tex 上，
 * 整页剪藏的克隆才读得到。右栏网页由 webview-mathjax.ts 交给 webFrame 跑，官方 Chrome 扩展程序用 chrome.scripting 在网页的 MAIN 世界跑，
 * 同一个函数（不引用外面的东西：要拿去别的世界单独跑）。返回写了几个；没有 MathJax 3 的网页什么都不做
 */
export function tagMathJaxInPage(): number {
  try {
    const mj = (window as unknown as { MathJax?: { startup?: { document?: { math?: Iterable<{ typesetRoot?: Element; math: string; display: boolean }> } } } }).MathJax
    const d = mj && mj.startup && mj.startup.document
    if (!d || !d.math) return 0
    let n = 0
    for (const m of d.math) {
      const r = m.typesetRoot
      if (r && r.setAttribute && !r.hasAttribute('data-cn-tex')) {
        r.setAttribute('data-cn-tex', m.math)
        r.setAttribute('data-cn-display', m.display ? '1' : '0')
        n++
      }
    }
    return n
  } catch {
    return 0
  }
}
